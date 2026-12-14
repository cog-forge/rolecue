package voicebench

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
)

func groupFinal(runs []Run, arm, scenario, group string) string {
	var v []int64
	for _, r := range runs {
		if r.Arm == arm && r.Scenario == scenario && r.Group == group && r.Status == StatusOK {
			if x, ok := r.Marks.FinalAfterEOS(); ok {
				v = append(v, x)
			}
		}
	}
	return fmtSummary(Summarize(v))
}

func scenFinal(runs []Run, arm, scenario string) string {
	var v []int64
	for _, r := range runs {
		if r.Arm == arm && r.Scenario == scenario && r.Status == StatusOK {
			if x, ok := r.Marks.FinalAfterEOS(); ok {
				v = append(v, x)
			}
		}
	}
	return fmtSummary(Summarize(v))
}

func techTerms(runs []Run, arm string) (missed, total int) {
	for _, r := range runs {
		if r.Arm != arm || r.Scenario != "S4" || (r.Status != StatusOK && r.Status != StatusNoSpeech) {
			continue
		}
		i, err := strconv.Atoi(strings.TrimPrefix(r.ClipID, "tech/"))
		if err != nil || i < 1 || i > len(TechScripts) {
			continue
		}
		m, t := TermMisses(TechScripts[i-1].Terms, r.Hypothesis)
		missed += m
		total += t
	}
	return missed, total
}

func partialChanges(runs []Run, arm string) int {
	n := 0
	for _, r := range runs {
		if r.Arm == arm {
			n += PartialChanges(r.Events)
		}
	}
	return n
}

func bargeIn(runs []Run, arm string) (detected, total int, delays []int64) {
	for _, r := range runs {
		if r.Arm != arm || r.Scenario != "S5" || (r.Status != StatusOK && r.Status != StatusNoSpeech) {
			continue
		}
		total++
		if d, ok := BargeInDelay(r.Events, r.Marks.SpeechStart); ok {
			detected++
			delays = append(delays, d)
		}
	}
	return detected, total, delays
}

func distractors(runs []Run, arm string) (hit, total int) {
	for _, r := range runs {
		if r.Arm != arm || r.Scenario != "S6" || (r.Status != StatusOK && r.Status != StatusNoSpeech) {
			continue
		}
		total++
		if Interrupted(r.Events) {
			hit++
		}
	}
	return hit, total
}

func distractor(runs []Run, arm, id string) string {
	for _, r := range runs {
		if r.Arm == arm && r.Scenario == "S6" && r.ClipID == "distractor/"+id {
			switch {
			case r.Status != StatusOK && r.Status != StatusNoSpeech:
				return "not measured (" + r.Reason + ")"
			case Interrupted(r.Events):
				return "interrupted"
			}
			return "quiet"
		}
	}
	return "not measured"
}

func pauses(runs []Run, arm string) (short, long string) {
	count := func(prefix string) string {
		n, prem := 0, 0
		for _, r := range runs {
			if r.Arm == arm && r.Scenario == "S7" && strings.HasPrefix(r.ClipID, prefix) && (r.Status == StatusOK || r.Status == StatusNoSpeech) {
				n++
				prem += PrematureFinals(r.Events, r.Marks.EndOfSpeech)
			}
		}
		if n == 0 {
			return "not measured"
		}
		return fmt.Sprintf("%d in %d runs", prem, n)
	}
	return count("pause-1500/"), count("pause-3000/")
}

func ttsRow(runs []TTSRun, path string) string {
	n, ok, pass := 0, 0, 0
	var elapsed, first, drift []int64
	var corr []float64
	for _, r := range runs {
		if r.Path != path {
			continue
		}
		n++
		if r.Status != StatusOK {
			continue
		}
		ok++
		if r.Check.Pass {
			pass++
		}
		elapsed = append(elapsed, r.ElapsedMs)
		first = append(first, r.FirstMs)
		if r.Check.Count > 0 {
			drift = append(drift, r.Check.DriftMs)
		}
		if r.Check.HasCorr {
			corr = append(corr, r.Check.Correlation)
		}
	}
	if n == 0 {
		return fmt.Sprintf("| %s | not measured | | | | |", path)
	}
	wait := fmtSummary(Summarize(elapsed))
	if path == "voicelive" {
		wait = "first audio " + fmtSummary(Summarize(first))
	}
	dr := "no visemes"
	if len(drift) > 0 {
		dr = fmt.Sprintf("%.0f ms", Summarize(drift).Median)
	}
	cr := "not computed"
	if len(corr) > 0 {
		sort.Float64s(corr)
		cr = fmt.Sprintf("%.2f (n=%d)", corr[len(corr)/2], len(corr))
	}
	return fmt.Sprintf("| %s | %d / %d | %s | %d of %d | %s | %s |", path, ok, n, wait, pass, ok, dr, cr)
}

// voiceLiveTokenRates returns the audio tokens per audio second measured in Voice Live runs that carried usage.
func voiceLiveTokenRates(runs []Run) (inRate, outRate float64, ok bool) {
	var inTok, outTok int
	var inSec, outSec float64
	for _, r := range runs {
		if r.Arm != "b" || r.Status != StatusOK || (r.AudioInTokens == 0 && r.AudioOutTok == 0) {
			continue
		}
		inTok += r.AudioInTokens
		inSec += r.AudioSeconds
		outTok += r.AudioOutTok
		outSec += float64(r.ReplyAudioMs) / 1000
	}
	if inSec == 0 || outSec == 0 {
		return 0, 0, false
	}
	return float64(inTok) / inSec, float64(outTok) / outSec, true
}

func setupMedian(runs []Run) string {
	var v []int64
	for _, r := range runs {
		if r.Arm == "b" && strings.HasPrefix(r.Note, "setup_ms=") {
			if x, err := strconv.ParseInt(strings.TrimPrefix(r.Note, "setup_ms="), 10, 64); err == nil {
				v = append(v, x)
			}
		}
	}
	if len(v) == 0 {
		return ""
	}
	return fmtSummary(Summarize(v))
}

// limitsFromRuns reports error classes seen, so a quota or auth problem is visible next to the numbers.
func limitsFromRuns(d Data) []string {
	count := map[string]int{}
	for _, r := range d.Runs {
		if r.Status != StatusOK && r.Status != StatusNoSpeech {
			count[r.Arm+": "+r.Status+" ("+r.Reason+")"]++
		}
	}
	var out []string
	for _, k := range sortedKeys(count) {
		out = append(out, fmt.Sprintf("Runs not completed — %s: %d.", k, count[k]))
	}
	return out
}
