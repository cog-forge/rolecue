package benchmark

import (
	"encoding/csv"
	"fmt"
	"io"
	"maps"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
)

var thresholds = [...]float64{0.60, 0.70, 0.80}

type warnings struct{ correctHint, extra, missed, correctQuiet, significantMiss int }

type summary struct {
	counts                                   WordCounts
	scored, known, unknown, noSpeech, failed int
	notRun, terms, wrongTerms, significant   int
	meaningReviewed, significantWithoutScore int
	warnings                                 [len(thresholds)]warnings
}

func (s *summary) add(row scored) {
	switch row.Status {
	case Failed:
		s.failed++
	case NotRun:
		s.notRun++
	case NoSpeech:
		s.noSpeech++
	case OK:
		if row.Confidence == nil {
			s.unknown++
		} else {
			s.known++
		}
	}
	if row.counts == nil {
		return
	}
	s.scored++
	s.counts.add(*row.counts)
	s.terms += len(row.termSpans)
	s.wrongTerms += row.wrongTerms
	if row.meaningErrorReviewed != nil {
		s.meaningReviewed++
	}
	significant := row.wrongTerms > 0 || row.meaningErrorReviewed != nil && *row.meaningErrorReviewed
	if significant && row.Confidence == nil {
		s.significantWithoutScore++
	}
	if row.Confidence == nil {
		return
	}
	if significant {
		s.significant++
	}
	wrong := row.counts.errors() > 0
	for i, threshold := range thresholds {
		count := &s.warnings[i]
		switch hint := stt.BelowConfidence(row.Confidence, threshold); {
		case hint && wrong:
			count.correctHint++
		case hint:
			count.extra++
		case wrong:
			count.missed++
			if significant {
				count.significantMiss++
			}
		default:
			count.correctQuiet++
		}
	}
}

// Evidence calculates the three publishable artifacts from the captured results and optional human labels.
func Evidence(corpus Corpus, capture Capture, review map[string]bool) (map[string]string, error) {
	rows, err := capture.score(corpus, review)
	if err != nil {
		return nil, err
	}
	return map[string]string{
		"report.md":    report(capture, rows, corpus.Duration()),
		"manifest.csv": manifest(rows),
		"clips.csv":    clipResults(rows),
	}, nil
}

func report(capture Capture, rows []scored, duration time.Duration) string {
	groups := make(map[string]*summary)
	pairs := make(map[string][2]*WordCounts)
	reasons := make(map[string]int)
	var requests int
	var audio time.Duration
	for _, row := range rows {
		for _, name := range []string{"All", "L1 " + row.l1, row.condition, "L1 " + row.l1 + " / " + row.condition} {
			if groups[name] == nil {
				groups[name] = &summary{}
			}
			groups[name].add(row)
		}
		if row.Status != NotRun {
			requests++
			audio += row.duration
		}
		if row.Status == Failed {
			reasons[row.Reason]++
		}
		key := row.speaker + "/" + row.sourceID
		pair := pairs[key]
		if row.condition == "original" {
			pair[0] = row.counts
		} else {
			pair[1] = row.counts
		}
		pairs[key] = pair
	}
	all := groups["All"]
	meta := capture.Meta
	var out strings.Builder
	fmt.Fprintf(&out, "# KAN-390 · Azure STT benchmark\n\nMeasured %s against [%s](%s), licensed CC BY-NC 4.0.\n\n", meta.MeasuredAt.Format(time.RFC3339), Dataset, Source)
	if capture.Incomplete() {
		fmt.Fprint(&out, "**Incomplete run.** Provider failures and unattempted clips are outside the WER denominator.\n\n")
	}
	fmt.Fprintf(&out, "- Azure Fast Transcription `%s`, region `%s`, locale `%s`, timeout `%s`\n- API revision `%s` (dirty working tree: %t)\n- %d planned clips (%.3f s), %d transcription attempts (%.3f s of input audio). Provider-billed seconds can differ.\n- Input audio was 16-bit PCM WAV. Each original has a seeded pink-noise variant at +10 dB SNR. The interview browser can instead send WebM/Opus.\n\n", meta.APIVersion, meta.Region, meta.Locale, meta.Timeout, meta.Revision, meta.Dirty, len(rows), duration.Seconds(), requests, audio.Seconds())
	if meta.MinInterval != "" {
		fmt.Fprintf(&out, "Requests were spaced at least `%s` apart.\n\n", meta.MinInterval)
	}
	fmt.Fprint(&out, "## Word error rate\n\nWER is the sum of word substitutions, deletions and insertions divided by the number of reference words. Tokens are lowercased sequences of Unicode letters or numbers. Punctuation acts as a separator. For example, `OAuth` matches `oauth`, while `A.P.I.` produces three tokens. A no-speech result uses an empty hypothesis.\n\n")
	fmt.Fprint(&out, "| Group | Scored clips | Words | S | D | I | WER | No speech | Failed | Unattempted | Missing confidence on draft | Marked term errors |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n")
	for _, key := range slices.Sorted(maps.Keys(groups)) {
		s := groups[key]
		fmt.Fprintf(&out, "| %s | %d | %d | %d | %d | %d | %s | %d | %d | %d | %d | %d/%d |\n", key, s.scored, s.counts.Reference, s.counts.Substitutions, s.counts.Deletions, s.counts.Insertions, werLabel(s.counts), s.noSpeech, s.failed, s.notRun, s.unknown, s.wrongTerms, s.terms)
	}
	var original, noisy WordCounts
	var complete int
	for _, pair := range pairs {
		if pair[0] != nil && pair[1] != nil {
			complete++
			original.add(*pair[0])
			noisy.add(*pair[1])
		}
	}
	if complete > 0 {
		fmt.Fprintf(&out, "\nAcross %d complete pairs, WER was %s on originals and %s with noise (%+.2f percentage points).\n", complete, werLabel(original), werLabel(noisy), noisy.wer()-original.wer())
	}
	for _, reason := range slices.Sorted(maps.Keys(reasons)) {
		fmt.Fprintf(&out, "\n- Failed `%s`: %d\n", reason, reasons[reason])
	}
	fmt.Fprint(&out, "\n## Retake hints\n\n`0.70` is the preselected default for a discretionary hint. A score below the threshold triggers a hint. The same Azure results are reused at every threshold. Hints are evaluated on transcribed drafts with a score. Missing scores and no-speech results are counted above. Significant errors below are marked-term errors and any additional errors identified in manual meaning review.\n\n")
	fmt.Fprint(&out, "| Group | Threshold | Correct hint | Extra hint / correct draft | Miss / incorrect draft | Correctly quiet | Known significant misses / significant drafts |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n")
	for _, key := range slices.Sorted(maps.Keys(groups)) {
		s := groups[key]
		for i, threshold := range thresholds {
			w := s.warnings[i]
			fmt.Fprintf(&out, "| %s | %.2f | %d | %d/%d | %d/%d | %d | %d/%d |\n", key, threshold, w.correctHint, w.extra, w.extra+w.correctQuiet, w.missed, w.missed+w.correctHint, w.correctQuiet, w.significantMiss, s.significant)
		}
	}
	w := all.warnings[1]
	fmt.Fprintf(&out, "\nAt `0.70`, %d of %d correct draft(s) received an extra hint and %d of %d incorrect draft(s) with a score were missed. Azure returned usable confidence for %d of %d transcribed draft(s). %d known significant error(s) were in clips outside the threshold comparison. Manual meaning review covered %d clip(s).\n", w.extra, w.extra+w.correctQuiet, w.missed, w.missed+w.correctHint, all.known, all.known+all.unknown, all.significantWithoutScore, all.meaningReviewed)
	fmt.Fprint(&out, "\n## Limits and reproduction\n\nThese are clips from a small selection of read English across first-language groups, plus simulated noise. The marked vocabulary measures the terms available in the corpus and gives limited evidence about software interview jargon. Counts with denominator zero have no observations. See `manifest.csv` for source IDs, exact audio and reference hashes, seed and corrections. See `clips.csv` for the individual measurements. Use the reproduction commands in the [benchmark guide](../README.md).\n")
	return out.String()
}

func werLabel(counts WordCounts) string {
	if counts.Reference == 0 {
		return "—"
	}
	return fmt.Sprintf("%.2f%%", counts.wer())
}

func manifest(rows []scored) string {
	return writeCSV([]string{"id", "dataset", "source", "speaker", "clip_id", "l1", "condition", "source_audio", "source_transcript", "source_sha256", "input_sha256", "reference_tokens_sha256", "seed", "snr_db", "terms", "replace_from", "replace_to", "correction_reason"}, rows, func(r scored) []string {
		var seed, snr string
		if r.condition == "pink_noise" {
			seed, snr = strconv.FormatUint(r.seed, 10), strconv.FormatFloat(noiseSNR, 'f', 0, 64)
		}
		return []string{r.id(), Dataset, Source, r.speaker, r.sourceID, r.l1, r.condition, filepath.ToSlash(filepath.Join(r.speaker, "wav", r.sourceID+".wav")), filepath.ToSlash(filepath.Join(r.speaker, "transcript", r.sourceID+".txt")), r.sourceHash, r.audioHash, r.referenceHash, seed, snr, r.terms, r.replaceFrom, r.replaceTo, r.reason}
	})
}

func clipResults(rows []scored) string {
	return writeCSV([]string{"id", "l1", "condition", "status", "failure_reason", "input_seconds", "substitutions", "deletions", "insertions", "reference_words", "wer_pct", "confidence", "hint_0.60", "hint_0.70", "hint_0.80", "marked_terms", "marked_term_errors", "meaning_error_reviewed"}, rows, func(r scored) []string {
		var s, d, i, n, wer, conf, h60, h70, h80, terms, wrongTerms, reviewed string
		if r.counts != nil {
			s, d, i, n = strconv.Itoa(r.counts.Substitutions), strconv.Itoa(r.counts.Deletions), strconv.Itoa(r.counts.Insertions), strconv.Itoa(r.counts.Reference)
			wer = strconv.FormatFloat(r.counts.wer(), 'f', 6, 64)
			terms, wrongTerms = strconv.Itoa(len(r.termSpans)), strconv.Itoa(r.wrongTerms)
		}
		if r.Confidence != nil {
			conf = strconv.FormatFloat(*r.Confidence, 'g', -1, 64)
			h60 = strconv.FormatBool(stt.BelowConfidence(r.Confidence, thresholds[0]))
			h70 = strconv.FormatBool(stt.BelowConfidence(r.Confidence, thresholds[1]))
			h80 = strconv.FormatBool(stt.BelowConfidence(r.Confidence, thresholds[2]))
		}
		if r.meaningErrorReviewed != nil {
			reviewed = strconv.FormatBool(*r.meaningErrorReviewed)
		}
		return []string{r.id(), r.l1, r.condition, r.Status, r.Reason, strconv.FormatFloat(r.duration.Seconds(), 'f', 6, 64), s, d, i, n, wer, conf, h60, h70, h80, terms, wrongTerms, reviewed}
	})
}

func writeCSV(header []string, rows []scored, fields func(scored) []string) string {
	var out strings.Builder
	writer := csv.NewWriter(&out)
	_ = writer.Write(header)
	for _, row := range rows {
		_ = writer.Write(fields(row))
	}
	writer.Flush()
	return out.String()
}

func ReadReview(input io.Reader) (map[string]bool, error) {
	reader := csv.NewReader(input)
	header, err := reader.Read()
	if err != nil || !slices.Equal(header, []string{"id", "meaning_error"}) {
		return nil, fmt.Errorf("review header must be id,meaning_error")
	}
	labels := make(map[string]bool)
	for {
		row, err := reader.Read()
		if err == io.EOF {
			return labels, nil
		}
		if err != nil {
			return nil, err
		}
		label, err := strconv.ParseBool(row[1])
		_, duplicate := labels[row[0]]
		if err != nil || duplicate {
			return nil, fmt.Errorf("invalid or duplicate meaning review for %s", row[0])
		}
		labels[row[0]] = label
	}
}
