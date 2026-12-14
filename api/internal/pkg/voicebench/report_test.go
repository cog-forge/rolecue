package voicebench

import (
	"encoding/csv"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func s2run(arm, group string, i int, eos, finalAfter int64, hyp string) Run {
	m := NewMarks(100, eos)
	m.Final = eos + finalAfter
	m.FirstPartial = 400
	return Run{Arm: arm, Scenario: "S2", ClipID: fmt.Sprintf("%s/%s/%d", arm, group, i), Group: group, Status: StatusOK, Marks: m, Hypothesis: hyp, Reference: "will we ever forget it",
		Events: []Event{{Kind: "final", AtMs: m.Final, Text: hyp}}}
}

func fixture() Data {
	d := Data{Meta: Meta{RunID: "t", Date: "2026-12-14", VoiceLiveTier: "std", Caps: Caps{1080, 150, 3}}}
	for i := range 4 {
		d.Runs = append(d.Runs,
			s2run("a", "vi", i, 3000, 900+int64(i)*10, "will we ever forget it"),
			s2run("a1", "vi", i, 3000, 300, "will we ever forget it"),
			s2run("b", "vi", i, 3000, 350, "well we ever forget"),
		)
	}
	d.TTS = []TTSRun{{Path: "rest", Question: 1, Status: StatusOK, ElapsedMs: 600}, {Path: "rest", Question: 2, Status: StatusOK, ElapsedMs: 800}}
	return d
}

func TestAnalyzeNumbersAndGates(t *testing.T) {
	a := Analyze(fixture())
	if a.TTSStandInMs != 700 || a.TTSStandInPath != "rest" {
		t.Fatalf("tts stand-in %v %q", a.TTSStandInMs, a.TTSStandInPath)
	}
	if got := a.Latency["a"].Final.Median; got != 915 {
		t.Fatalf("A final median %v", got)
	}
	if got := a.Latency["a1"].ReplyEstimate.Median; got != 1000 { // 300 + 700
		t.Fatalf("A1 next audio %v", got)
	}
	var g1a1, g4b string
	for _, g := range a.Gates {
		if g.Gate == "G1 latency" && g.Arm == "a1" {
			g1a1 = g.Verdict
		}
		if g.Gate == "G4 accuracy" && g.Arm == "b" {
			g4b = g.Verdict
		}
		if g.Gate == "G2 no false interruption" && g.Verdict != NotMeasured {
			t.Fatalf("no S6 runs, gate must say not measured: %+v", g)
		}
	}
	if g1a1 != Pass { // 1000 vs 1615 = 62%
		t.Fatalf("G1 for A1 = %q", g1a1)
	}
	if g4b != Fail { // "well we ever forget" misses words against the 0-error baseline of A
		t.Fatalf("G4 for B = %q", g4b)
	}
	if len(a.Recommendation) == 0 || !strings.Contains(a.Recommendation[0], "No ranking") {
		t.Fatalf("with unmeasured gates there must be no ranking: %v", a.Recommendation)
	}
}

func TestRecommendationRule(t *testing.T) {
	pass := func(gate, arm string) GateResult { return GateResult{gate, arm, Pass, ""} }
	fail := func(gate, arm string) GateResult { return GateResult{gate, arm, Fail, ""} }
	all := func(arm string, v func(string, string) GateResult) []GateResult {
		return []GateResult{v("G1 latency", arm), v("G2 no false interruption", arm), v("G3 pauses", arm), v("G4 accuracy", arm)}
	}
	// B passes everything, A1 fails G2: Voice Live first.
	g := append(all("b", pass), GateResult{"G5 mouth", "voicelive", Pass, ""})
	g = append(g, pass("G1 latency", "a1"), fail("G2 no false interruption", "a1"), pass("G3 pauses", "a1"), pass("G4 accuracy", "a1"))
	if r := recommend(g); !strings.Contains(r[0], "419 (Voice Live) first") {
		t.Fatalf("%v", r)
	}
	// B fails G2: 418 first and a warning about 419.
	g = append(all("a1", pass), all("b", pass)...)
	g = append(g, GateResult{"G5 mouth", "voicelive", Pass, ""})
	for i := range g {
		if g[i].Arm == "b" && g[i].Gate == "G2 no false interruption" {
			g[i].Verdict = Fail
		}
	}
	r := recommend(g)
	if !strings.Contains(r[0], "418") || !strings.Contains(strings.Join(r, " "), "clarification segment") {
		t.Fatalf("%v", r)
	}
	// both fail G1.
	g = []GateResult{fail("G1 latency", "a1"), fail("G1 latency", "b")}
	if r := recommend(g); !strings.Contains(strings.Join(r, " "), "neither streaming path beats") {
		t.Fatalf("%v", r)
	}
}

func TestReportTracesToCSV(t *testing.T) {
	d := fixture()
	dir := filepath.Join(t.TempDir(), "run")
	if err := WriteEvidence(dir, d); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{"report.md", "runs.csv", "scenarios.csv", "visemes.csv", "manifest.csv", "tally.csv"} {
		if _, err := os.Stat(filepath.Join(dir, f)); err != nil {
			t.Fatal(err)
		}
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "runs.csv"))
	rows, err := csv.NewReader(strings.NewReader(string(raw))).ReadAll()
	if err != nil || len(rows) != 13 || rows[0][0] != "counted" {
		t.Fatalf("rows %d %v", len(rows), err)
	}
	col := map[string]int{}
	for i, h := range rows[0] {
		col[h] = i
	}
	var finals []int64
	for _, r := range rows[1:] {
		if r[col["arm"]] == "a" && r[col["scenario"]] == "S2" && r[col["counted"]] == "true" {
			v, _ := strconv.ParseInt(r[col["final_after_eos_ms"]], 10, 64)
			finals = append(finals, v)
		}
	}
	a := Analyze(d)
	if Summarize(finals).Median != a.Latency["a"].Final.Median {
		t.Fatal("the CSV rows must reproduce the median printed in the report")
	}
	md, _ := os.ReadFile(filepath.Join(dir, "report.md"))
	if !strings.Contains(string(md), "915 ms") || !strings.Contains(string(md), "indicative") {
		t.Fatal("report lacks the A median or the small-sample warning")
	}
	if strings.Contains(string(md), "api-key") || strings.Contains(string(md), "Ocp-Apim") {
		t.Fatal("report must hold no credentials")
	}
}

func TestEffectiveKeepsTheLastResultPerClip(t *testing.T) {
	runs := []Run{
		{Arm: "a", Scenario: "S2", ClipID: "x", Status: StatusOK, Hypothesis: "first"},
		{Arm: "a", Scenario: "S2", ClipID: "x", Status: StatusError, Reason: "canceled"},
		{Arm: "a", Scenario: "S2", ClipID: "x", Status: StatusOK, Hypothesis: "second"},
		{Arm: "a", Scenario: "S3", ClipID: "y", Status: StatusError, Reason: "rate_limited"},
		{Arm: "a", Scenario: "S3", ClipID: "y", Status: StatusOK, Hypothesis: "retry"},
		{Arm: "a", Scenario: "S3", ClipID: "z", Status: StatusError, Reason: "rate_limited"},
		{Arm: "b", Scenario: "S2", ClipID: "x", Status: StatusOK},
	}
	kept, counted := Effective(runs)
	if len(kept) != 4 || counted[0] || counted[1] || !counted[2] || counted[3] || !counted[4] || !counted[5] || !counted[6] {
		t.Fatalf("kept %d counted %v", len(kept), counted)
	}
}

func TestG4bComparesAgainstTheSameInputControl(t *testing.T) {
	d := fixture()
	ctl := s2run("a-16k", "vi", 0, 3000, 500, "will we ever forget") // one word wrong of five, like B's hypotheses
	d.Runs = append(d.Runs, ctl)
	a := Analyze(d)
	var got GateResult
	for _, g := range a.Gates {
		if g.Gate == "G4b accuracy at equal input (not in the spec)" && g.Arm == "b" {
			got = g
		}
	}
	if got.Verdict == "" || got.Verdict == NotMeasured {
		t.Fatalf("G4b must be computed when the control ran: %+v", got)
	}
	d.Runs = d.Runs[:len(d.Runs)-1]
	for _, g := range Analyze(d).Gates {
		if g.Gate == "G4b accuracy at equal input (not in the spec)" && g.Verdict != NotMeasured {
			t.Fatalf("without the control G4b is not measured: %+v", g)
		}
	}
}
