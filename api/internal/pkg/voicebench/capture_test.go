package voicebench

import (
	"os"
	"path/filepath"
	"testing"
)

func TestCaptureRoundTripAndPrivateMode(t *testing.T) {
	path := filepath.Join(t.TempDir(), "d", "capture.jsonl")
	c, err := OpenCapture(path)
	if err != nil {
		t.Fatal(err)
	}
	run := Run{Arm: "a", ClipID: "x", Marks: NewMarks(1, 2), Status: StatusOK, Events: []Event{{Kind: "final", AtMs: 5, Text: "hi"}}}
	for _, w := range []struct {
		k string
		v any
	}{{KindMeta, Meta{RunID: "r1"}}, {KindRun, run}, {KindTTS, TTSRun{Path: "rest", Chars: 5}}, {KindProbe, Probe{Name: "p", OK: true}}, {KindSpend, Spend{Label: "s", USD: 1}}} {
		if err := c.Write(w.k, w.v); err != nil {
			t.Fatal(err)
		}
	}
	_ = c.Close()
	if st, _ := os.Stat(path); st.Mode().Perm() != 0o600 {
		t.Fatalf("capture mode %v", st.Mode())
	}
	d, err := ReadCapture(path)
	if err != nil || d.Meta.RunID != "r1" || len(d.Runs) != 1 || d.Runs[0].Events[0].Text != "hi" || len(d.TTS) != 1 || len(d.Probes) != 1 || len(d.Spend) != 1 {
		t.Fatalf("%+v %v", d, err)
	}
	if d.Runs[0].Marks.FirstPartial != Unset {
		t.Fatal("unset marks must survive the round trip as -1")
	}
}

func TestDiscardRemovesEarlierRunsOnly(t *testing.T) {
	path := filepath.Join(t.TempDir(), "c.jsonl")
	c, _ := OpenCapture(path)
	_ = c.Write(KindRun, Run{Arm: "b", Scenario: "S2", ClipID: "old"})
	_ = c.Write(KindRun, Run{Arm: "a", Scenario: "S2", ClipID: "keep"})
	_ = c.Write(KindDiscard, Discard{Arm: "b", Scenario: "S2", Reason: "bug"})
	_ = c.Write(KindRun, Run{Arm: "b", Scenario: "S2", ClipID: "new"})
	_ = c.Close()
	d, err := ReadCapture(path)
	if err != nil || len(d.Runs) != 2 || d.Runs[0].ClipID != "keep" || d.Runs[1].ClipID != "new" || len(d.Discarded) != 1 {
		t.Fatalf("%+v %v", d, err)
	}
}
