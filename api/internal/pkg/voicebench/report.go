package voicebench

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt/benchmark"
)

func itoa(v int64) string { return strconv.FormatInt(v, 10) }

func optMs(v int64) string {
	if v < 0 {
		return ""
	}
	return itoa(v)
}

func boolStr(b bool) string { return strconv.FormatBool(b) }

func writeCSV(header []string, rows [][]string) string {
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	_ = w.Write(header)
	_ = w.WriteAll(rows)
	w.Flush()
	return buf.String()
}

// RunsCSV is one row per (clip, arm, repeat): the integer marks, the derived waits and the counts.
func RunsCSV(runs []Run, counted []bool) string {
	header := []string{"counted", "arm", "scenario", "clip_id", "group", "repeat", "status", "reason", "audio_seconds", "speech_start_ms", "eos_ms",
		"first_partial_ms", "final_ms", "reply_ms", "final_after_eos_ms", "reply_after_eos_ms", "first_partial_after_start_ms",
		"subst", "del", "ins", "ref_words", "speech_start_events", "partials", "finals", "premature_finals", "barge_in_delay_ms", "interrupted",
		"partial_changes", "audio_in_tokens", "audio_out_tokens", "reply_audio_ms", "note"}
	var rows [][]string
	for i, r := range runs {
		fa, _ := r.Marks.FinalAfterEOS()
		ra, _ := r.Marks.ReplyAfterEOS()
		pa, _ := r.Marks.FirstPartialAfterStart()
		var c benchmark.WordCounts
		scored := r.Reference != "" && (r.Status == StatusOK || r.Status == StatusNoSpeech)
		if scored {
			c = benchmark.Score(r.Reference, r.Hypothesis)
		}
		bd, hasBd := BargeInDelay(r.Events, r.Marks.SpeechStart)
		starts, partials, finals := 0, 0, 0
		for _, e := range r.Events {
			switch e.Kind {
			case "speech_start":
				starts++
			case "partial":
				partials++
			case "final":
				finals++
			}
		}
		row := []string{boolStr(counted == nil || counted[i]), r.Arm, r.Scenario, r.ClipID, r.Group, strconv.Itoa(r.Repeat), r.Status, r.Reason, fmt.Sprintf("%.2f", r.AudioSeconds),
			itoa(r.Marks.SpeechStart), itoa(r.Marks.EndOfSpeech), optMs(r.Marks.FirstPartial), optMs(r.Marks.Final), optMs(r.Marks.ReplyStart),
			optIf(r.Marks.Final >= 0, fa), optIf(r.Marks.ReplyStart >= 0, ra), optIf(r.Marks.FirstPartial >= 0, pa),
			"", "", "", "", strconv.Itoa(starts), strconv.Itoa(partials), strconv.Itoa(finals),
			strconv.Itoa(PrematureFinals(r.Events, r.Marks.EndOfSpeech)), optIf(hasBd && r.Scenario == "S5", bd), boolStr(Interrupted(r.Events)),
			strconv.Itoa(PartialChanges(r.Events)), strconv.Itoa(r.AudioInTokens), strconv.Itoa(r.AudioOutTok), itoa(r.ReplyAudioMs), r.Note}
		if scored {
			row[17], row[18], row[19], row[20] = strconv.Itoa(c.Substitutions), strconv.Itoa(c.Deletions), strconv.Itoa(c.Insertions), strconv.Itoa(c.Reference)
		}
		rows = append(rows, row)
	}
	return writeCSV(header, rows)
}

func optIf(ok bool, v int64) string {
	if !ok {
		return ""
	}
	return itoa(v)
}

// ScenariosCSV is the turn-taking subset (S5 to S7) with the judgement of each run.
func ScenariosCSV(runs []Run) string {
	header := []string{"arm", "scenario", "clip_id", "status", "reason", "interrupted", "speech_start_events", "premature_finals", "barge_in_delay_ms", "partial_changes"}
	var rows [][]string
	for _, r := range runs {
		if r.Scenario != "S5" && r.Scenario != "S6" && r.Scenario != "S7" {
			continue
		}
		starts := 0
		for _, e := range r.Events {
			if e.Kind == "speech_start" {
				starts++
			}
		}
		bd, ok := BargeInDelay(r.Events, r.Marks.SpeechStart)
		rows = append(rows, []string{r.Arm, r.Scenario, r.ClipID, r.Status, r.Reason, boolStr(Interrupted(r.Events)), strconv.Itoa(starts),
			strconv.Itoa(PrematureFinals(r.Events, r.Marks.EndOfSpeech)), optIf(ok && r.Scenario == "S5", bd), strconv.Itoa(PartialChanges(r.Events))})
	}
	return writeCSV(header, rows)
}

// VisemesCSV is one row per synthesized utterance.
func VisemesCSV(runs []TTSRun) string {
	header := []string{"path", "question", "chars", "status", "reason", "elapsed_ms", "first_audio_ms", "audio_ms", "visemes", "monotonic", "last_offset_ms", "drift_ms", "energy_correlation", "pass"}
	var rows [][]string
	for _, r := range runs {
		corr := ""
		if r.Check.HasCorr {
			corr = fmt.Sprintf("%.3f", r.Check.Correlation)
		}
		rows = append(rows, []string{r.Path, strconv.Itoa(r.Question), strconv.Itoa(r.Chars), r.Status, r.Reason, itoa(r.ElapsedMs), itoa(r.FirstMs), itoa(r.AudioMs),
			strconv.Itoa(r.Check.Count), boolStr(r.Check.Monotonic), itoa(r.Check.LastOffsetMs), itoa(r.Check.DriftMs), corr, boolStr(r.Check.Pass)})
	}
	return writeCSV(header, rows)
}

// ManifestCSV lists every distinct input of the run.
func ManifestCSV(runs []Run) string {
	header := []string{"clip_id", "group", "scenario", "speech_start_ms", "eos_ms", "reference_words", "source_sha256"}
	seen := map[string]bool{}
	var rows [][]string
	for _, r := range runs {
		key := r.Scenario + "|" + r.ClipID
		if seen[key] {
			continue
		}
		seen[key] = true
		rows = append(rows, []string{r.ClipID, r.Group, r.Scenario, itoa(r.Marks.SpeechStart), itoa(r.Marks.EndOfSpeech), strconv.Itoa(len(splitWords(r.Reference))), r.ClipSHA})
	}
	return writeCSV(header, rows)
}

// TallyCSV is the cumulative spend, one row per call.
func TallyCSV(spend []Spend) string {
	header := []string{"call", "audio_seconds", "characters", "usd", "cum_audio_seconds", "cum_characters", "cum_sessions", "cum_usd"}
	var rows [][]string
	var audio, usd float64
	chars, sessions := 0, 0
	for _, s := range spend {
		audio += s.AudioSeconds
		usd += s.USD
		chars += s.Characters
		if strings.HasPrefix(s.Label, "refund ") {
			sessions--
		} else {
			sessions++
		}
		rows = append(rows, []string{s.Label, f(s.AudioSeconds), strconv.Itoa(s.Characters), f(s.USD), f(audio), strconv.Itoa(chars), strconv.Itoa(sessions), f(usd)})
	}
	return writeCSV(header, rows)
}

// WriteEvidence writes the CSVs and report.md of a capture into dir (created if missing, files replaced).
func WriteEvidence(dir string, d Data) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	a := Analyze(d)
	_, counted := Effective(d.Runs)
	files := map[string]string{
		"runs.csv": RunsCSV(d.Runs, counted), "scenarios.csv": ScenariosCSV(a.Data.Runs), "visemes.csv": VisemesCSV(d.TTS),
		"manifest.csv": ManifestCSV(a.Data.Runs), "tally.csv": TallyCSV(d.Spend), "report.md": ReportMD(a),
	}
	for name, body := range files {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			return err
		}
	}
	return nil
}
