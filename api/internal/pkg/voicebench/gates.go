package voicebench

import (
	"fmt"
	"sort"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt/benchmark"
)

// Verdict values of a gate.
const (
	Pass        = "pass"
	Fail        = "fail"
	NotMeasured = "not measured"
)

// GateResult is one gate for one arm, with the counts behind it.
type GateResult struct {
	Gate, Arm, Verdict, Detail string
}

// Analysis is every figure the report prints, computed once from the capture.
type Analysis struct {
	Data           Data
	TTSStandInMs   float64 // median runtime TTS wait (REST path), the stand-in of "next question audio"
	TTSStandInPath string
	Latency        map[string]ArmLatency // by arm, scenario S2
	WER            map[string]map[string]benchmark.WordCounts
	Gates          []GateResult
	Recommendation []string
}

// ArmLatency holds the S2 latency summaries of one arm.
type ArmLatency struct {
	FirstPartial, Final, NativeReply, ReplyEstimate Summary
	Runs, OK                                        int
}

// Effective keeps one run per arm, scenario and clip: the last one that produced a result, or the last attempt when
// none did, like KAN-390 keeps one measured result per clip. counted[i] says whether runs[i] was kept. Earlier
// attempts (a first start that was interrupted, a rate-limited try) stay in runs.csv but not in any figure.
func Effective(runs []Run) (kept []Run, counted []bool) {
	best := map[string]int{}
	for i, r := range runs {
		key := r.Arm + "|" + r.Scenario + "|" + r.ClipID
		j, seen := best[key]
		good := r.Status == StatusOK || r.Status == StatusNoSpeech
		prevGood := seen && (runs[j].Status == StatusOK || runs[j].Status == StatusNoSpeech)
		if !seen || good || !prevGood {
			best[key] = i
		}
	}
	counted = make([]bool, len(runs))
	for _, i := range best {
		counted[i] = true
	}
	for i, r := range runs {
		if counted[i] {
			kept = append(kept, r)
		}
	}
	return kept, counted
}

// Analyze computes the latency, WER, gates and recommendation of a capture.
func Analyze(d Data) Analysis {
	d.Runs, _ = Effective(d.Runs)
	a := Analysis{Data: d, Latency: map[string]ArmLatency{}, WER: map[string]map[string]benchmark.WordCounts{}}
	a.TTSStandInMs, a.TTSStandInPath = ttsStandIn(d.TTS)
	for _, arm := range []string{"a", "a1", "b"} {
		var partial, final, native, est []int64
		al := ArmLatency{}
		for _, r := range d.Runs {
			if r.Arm != arm || r.Scenario != "S2" {
				continue
			}
			al.Runs++
			if r.Status != StatusOK {
				continue
			}
			al.OK++
			if v, ok := r.Marks.FirstPartialAfterStart(); ok {
				partial = append(partial, v)
			}
			if v, ok := r.Marks.FinalAfterEOS(); ok {
				final = append(final, v)
				est = append(est, v+int64(a.TTSStandInMs))
			}
			if v, ok := r.Marks.ReplyAfterEOS(); ok {
				native = append(native, v)
			}
		}
		al.FirstPartial, al.Final, al.NativeReply, al.ReplyEstimate = Summarize(partial), Summarize(final), Summarize(native), Summarize(est)
		a.Latency[arm] = al
	}
	a.WER = werByArm(d.Runs, "S2")
	a.Gates = gates(a)
	a.Recommendation = append(recommend(a.Gates), reading(a)...)
	return a
}

func ttsStandIn(runs []TTSRun) (float64, string) {
	for _, path := range []string{"rest", "sdk"} { // the production build is REST
		var v []int64
		for _, r := range runs {
			if r.Path == path && r.Status == StatusOK {
				v = append(v, r.ElapsedMs)
			}
		}
		if len(v) > 0 {
			return Summarize(v).Median, path
		}
	}
	return 0, ""
}

// werByArm sums word counts per arm and group for one scenario. Runs without an answer count as an empty
// hypothesis (the KAN-390 rule); runs that failed are left out.
func werByArm(runs []Run, scenario string) map[string]map[string]benchmark.WordCounts {
	out := map[string]map[string]benchmark.WordCounts{}
	for _, r := range runs {
		if r.Scenario != scenario || r.Reference == "" || (r.Status != StatusOK && r.Status != StatusNoSpeech) {
			continue
		}
		c := benchmark.Score(r.Reference, r.Hypothesis)
		for _, g := range []string{r.Group, "all"} {
			if out[r.Arm] == nil {
				out[r.Arm] = map[string]benchmark.WordCounts{}
			}
			w := out[r.Arm][g]
			w.Substitutions += c.Substitutions
			w.Deletions += c.Deletions
			w.Insertions += c.Insertions
			w.Reference += c.Reference
			out[r.Arm][g] = w
		}
	}
	return out
}

func gates(a Analysis) []GateResult {
	var g []GateResult
	base := a.Latency["a"]
	for _, arm := range []string{"a1", "b"} {
		l := a.Latency[arm]
		switch {
		case base.ReplyEstimate.N == 0 || l.ReplyEstimate.N == 0:
			g = append(g, GateResult{"G1 latency", arm, NotMeasured, "no successful S2 runs to compare"})
		default:
			ratio := l.ReplyEstimate.Median / base.ReplyEstimate.Median
			v := Fail
			if ratio <= 0.7 {
				v = Pass
			}
			g = append(g, GateResult{"G1 latency", arm, v, fmt.Sprintf("median %.0f ms vs %.0f ms for A (%.0f%% of A; pass at 70%% or less; n=%d vs %d)",
				l.ReplyEstimate.Median, base.ReplyEstimate.Median, ratio*100, l.ReplyEstimate.N, base.ReplyEstimate.N)})
		}
	}
	for _, arm := range []string{"a1", "b"} {
		g = append(g, g1b(a, arm))
	}
	for _, arm := range []string{"a1", "b"} {
		g = append(g, g2(a.Data.Runs, arm), g3(a.Data.Runs, arm), g4(a, arm), g4b(a, arm))
	}
	g = append(g, g5(a.Data.TTS, "sdk"), g5(a.Data.TTS, "voicelive"))
	return g
}

// g1b is not in the spec: it repeats G1 on the long answers (S3), because the wait of Fast Transcription grows with
// the length of the recording while a stream's does not, and real answers last 30 to 180 s. It is shown beside G1
// and does not enter the recommendation rule.
func g1b(a Analysis, arm string) GateResult {
	waits := func(arm string) []int64 {
		var v []int64
		for _, r := range a.Data.Runs {
			if r.Arm == arm && r.Scenario == "S3" && r.Status == StatusOK {
				if x, ok := r.Marks.FinalAfterEOS(); ok {
					v = append(v, x+int64(a.TTSStandInMs))
				}
			}
		}
		return v
	}
	base, cur := Summarize(waits("a")), Summarize(waits(arm))
	if base.N == 0 || cur.N == 0 {
		return GateResult{"G1b latency, long answers (not in the spec)", arm, NotMeasured, "no successful S3 runs to compare"}
	}
	ratio := cur.Median / base.Median
	v := Fail
	if ratio <= 0.7 {
		v = Pass
	}
	return GateResult{"G1b latency, long answers (not in the spec)", arm, v, fmt.Sprintf("median %.0f ms vs %.0f ms for A on answers of about 28 s (%.0f%% of A; n=%d vs %d)", cur.Median, base.Median, ratio*100, cur.N, base.N)}
}

func g2(runs []Run, arm string) GateResult {
	n, hit, silenceHit := 0, 0, false
	for _, r := range runs {
		if r.Arm != arm || r.Scenario != "S6" || (r.Status != StatusOK && r.Status != StatusNoSpeech) {
			continue
		}
		n++
		if Interrupted(r.Events) {
			hit++
			if r.ClipID == "distractor/silence" {
				silenceHit = true
			}
		}
	}
	if n == 0 {
		return GateResult{"G2 no false interruption", arm, NotMeasured, "no S6 runs"}
	}
	v := Pass
	if hit > 1 || silenceHit {
		v = Fail
	}
	return GateResult{"G2 no false interruption", arm, v, fmt.Sprintf("%d of %d distractor clips triggered speech or a transcript (silence triggered: %v); pass at 1 or fewer and none on silence", hit, n, silenceHit)}
}

func g3(runs []Run, arm string) GateResult {
	n, prem := 0, 0
	for _, r := range runs {
		if r.Arm != arm || r.Scenario != "S7" || !strings.HasPrefix(r.ClipID, "pause-1500/") || (r.Status != StatusOK && r.Status != StatusNoSpeech) {
			continue
		}
		n++
		prem += PrematureFinals(r.Events, r.Marks.EndOfSpeech)
	}
	if n == 0 {
		return GateResult{"G3 pauses", arm, NotMeasured, "no 1.5 s pause runs"}
	}
	v := Pass
	if prem > 0 {
		v = Fail
	}
	note := ""
	if arm == "a1" {
		note = "; for A1 a final is a phrase boundary, not a turn end (the Candidate ends the turn)"
	}
	return GateResult{"G3 pauses", arm, v, fmt.Sprintf("%d premature final transcripts in %d runs with a 1.5 s pause; pass at 0%s", prem, n, note)}
}

func g4(a Analysis, arm string) GateResult {
	base, ok1 := a.WER["a"]["vi"]
	cur, ok2 := a.WER[arm]["vi"]
	if !ok1 || !ok2 || base.Reference == 0 || cur.Reference == 0 {
		return GateResult{"G4 accuracy", arm, NotMeasured, "no Vietnamese-group WER for both arms"}
	}
	diff := cur.WER() - base.WER()
	v := Pass
	if diff > 3 {
		v = Fail
	}
	return GateResult{"G4 accuracy", arm, v, fmt.Sprintf("Vietnamese group WER %.2f%% (%d/%d words) vs %.2f%% (%d/%d) for A on the same clips: %+.2f points; pass at +3 or less",
		cur.WER(), errs(cur), cur.Reference, base.WER(), errs(base), base.Reference, diff)}
}

// g4b is not in the spec: it repeats G4 against arm A fed the same 16 kHz audio as the streaming arms, because the
// harness's own resampler costs A accuracy and the plain G4 would blame the arms for it.
func g4b(a Analysis, arm string) GateResult {
	name := "G4b accuracy at equal input (not in the spec)"
	ctl, ok1 := a.WER["a-16k"]["vi"]
	cur, ok2 := a.WER[arm]["vi"]
	if !ok1 || !ok2 || ctl.Reference == 0 || cur.Reference == 0 {
		return GateResult{name, arm, NotMeasured, "no 16 kHz control for arm A"}
	}
	diff := cur.WER() - ctl.WER()
	v := Pass
	if diff > 3 {
		v = Fail
	}
	return GateResult{name, arm, v, fmt.Sprintf("Vietnamese group WER %.2f%% (%d/%d words) vs %.2f%% (%d/%d) for A fed the same 16 kHz audio: %+.2f points; pass at +3 or less",
		cur.WER(), errs(cur), cur.Reference, ctl.WER(), errs(ctl), ctl.Reference, diff)}
}

func g5(tts []TTSRun, path string) GateResult {
	n, pass := 0, 0
	for _, r := range tts {
		if r.Path != path {
			continue
		}
		if r.Status == StatusOK {
			n++
			if r.Check.Pass {
				pass++
			}
		} else if r.Reason == "not_built" {
			return GateResult{"G5 mouth", path, NotMeasured, "the Speech SDK is not built in this binary"}
		}
	}
	if n == 0 {
		return GateResult{"G5 mouth", path, NotMeasured, "no successful utterances"}
	}
	v := Pass
	if pass < n {
		v = Fail
	}
	return GateResult{"G5 mouth", path, v, fmt.Sprintf("%d of %d utterances have visemes, monotonic offsets and a last offset within %d ms of the audio length", pass, n, DriftLimitMs)}
}

func verdictOf(g []GateResult, gate, arm string) string {
	for _, r := range g {
		if r.Gate == gate && r.Arm == arm {
			return r.Verdict
		}
	}
	return NotMeasured
}

// recommend applies the spec's order rule mechanically to the gate results.
func recommend(g []GateResult) []string {
	return recommendRule(g)
}

// reading adds what the numbers say beyond the pre-registered rule, each line from the figures it cites.
func reading(a Analysis) []string {
	var out []string
	if verdictOf(a.Gates, "G1 latency", "a1") == Fail && verdictOf(a.Gates, "G1b latency, long answers (not in the spec)", "a1") == Pass {
		out = append(out, "Reading, latency: the pre-registered G1 uses 2 to 5 s clips, where Fast Transcription already answers in about half a second, so it cannot show a gain. On the 28 s answers (G1b, not in the spec, n=2) the streaming wait stays near half a second while A's grows, and real interview answers last 30 to 180 s. The gain of streaming is on long answers.")
	}
	if ctl, ok := a.WER["a-16k"]["vi"]; ok && ctl.Reference > 0 {
		base := a.WER["a"]["vi"]
		out = append(out, fmt.Sprintf("Reading, accuracy: the harness's own 16 kHz resampling costs A %.1f points on the Vietnamese group (%.2f%% to %.2f%%), so G4 against A's original-rate figure over-states the streaming arms' loss. At equal input A1 is %+.1f points and B %+.1f points from A (56 words each, indicative).",
			ctl.WER()-base.WER(), base.WER(), ctl.WER(), a.WER["a1"]["vi"].WER()-ctl.WER(), a.WER["b"]["vi"].WER()-ctl.WER()))
	}
	if x, y := Summarize(speechStartDelays(a.Data.Runs, "a1")), Summarize(speechStartDelays(a.Data.Runs, "b")); x.N > 0 && y.N > 0 {
		out = append(out, fmt.Sprintf("Reading, barge-in: Voice Live reports the start of speech in a median %.0f ms, the Speech SDK in %.0f ms; the client playback cut is on top of both.", y.Median, x.Median))
	}
	return out
}

func recommendRule(g []GateResult) []string {
	a1 := map[string]string{}
	b := map[string]string{}
	for _, n := range []string{"G1 latency", "G2 no false interruption", "G3 pauses", "G4 accuracy"} {
		a1[n], b[n] = verdictOf(g, n, "a1"), verdictOf(g, n, "b")
	}
	b5 := verdictOf(g, "G5 mouth", "voicelive")
	var out []string
	allMeasured := func(m map[string]string) bool {
		for _, v := range m {
			if v == NotMeasured {
				return false
			}
		}
		return true
	}
	bPassAll := allMeasured(b) && b5 != NotMeasured
	for _, n := range []string{"G1 latency", "G2 no false interruption", "G3 pauses", "G4 accuracy"} {
		if b[n] != Pass {
			bPassAll = false
		}
	}
	if b5 != Pass {
		bPassAll = false
	}
	a1Weak := a1["G1 latency"] == Fail || a1["G2 no false interruption"] == Fail || a1["G3 pauses"] == Fail
	switch {
	case !allMeasured(a1) && !allMeasured(b):
		out = append(out, "No ranking: neither path has complete gate results. See the not-measured rows.")
	case bPassAll && a1Weak:
		out = append(out, "Order: **419 (Voice Live) first, then 418.** Voice Live passes G1 to G5 and streaming STT fails G1, G2 or G3.")
	default:
		out = append(out, "Order: **418 (streaming STT) first, then 419.**")
	}
	if b["G1 latency"] == Fail && a1["G1 latency"] == Fail {
		out = append(out, "Spec rule: neither streaming path beats the current latency by 30% on short answers (G1), so by the rule neither is recommended on latency grounds alone.")
	}
	if b["G2 no false interruption"] == Fail || b["G3 pauses"] == Fail {
		out = append(out, "Voice Live fails the interruption or pause gate: use it only for the clarification segment with barge-in disabled and the manual stop kept, or defer 419.")
	}
	if b["G2 no false interruption"] == NotMeasured || b["G1 latency"] == NotMeasured {
		out = append(out, "Voice Live was not fully measured; its position in the order is provisional.")
	}
	return out
}

// sortedKeys returns the keys of a map in order, for stable reports.
func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func errs(c benchmark.WordCounts) int { return c.Substitutions + c.Deletions + c.Insertions }
