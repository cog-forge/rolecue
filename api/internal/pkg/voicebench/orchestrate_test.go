package voicebench

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

type fakePCM struct{ calls int }

func (f *fakePCM) Synthesize(context.Context, string, string) (Audio, error) {
	f.calls++
	return tone(24000, 2500, 6000), nil
}

type fakeSpeaker struct{}

func (fakeSpeaker) Speak(context.Context, string) Speech {
	return Speech{Status: StatusOK, FirstAudioMs: 300, AudioMs: 1000, PCM: tone(24000, 1000, 5000),
		Visemes: []Viseme{{0, 0}, {100, 2}, {950, 0}}, AudioOutTok: 20}
}

type recArm struct{ name, kind string }

func (r recArm) Name() string          { return r.name }
func (r recArm) Kind() string          { return r.kind }
func (r recArm) Seconds(Input) float64 { return 1 }
func (r recArm) Run(_ context.Context, in Input) Run {
	return Run{Arm: r.name, Scenario: in.Scenario, ClipID: in.Clip.ID, Status: StatusOK, Marks: NewMarks(0, 100)}
}

func newTestBench(t *testing.T) (*Bench, string) {
	t.Helper()
	dir := t.TempDir()
	cp := filepath.Join(dir, "capture.jsonl")
	c, err := OpenCapture(cp)
	if err != nil {
		t.Fatal(err)
	}
	tally, _ := NewTally(Caps{AudioSeconds: 10000, Sessions: 1000, USD: 100})
	synthesizer := fakeSynth{res: tts.Result{Audio: make([]byte, 48000), Visemes: []tts.Viseme{{OffsetMs: 0, ID: 0}, {OffsetMs: 2000, ID: 0}}}}
	b := &Bench{
		Fast: recArm{"a", "fast"}, Commit: recArm{"a1", "stream"}, Free: recArm{"a1", "stream"},
		VL: recArm{"b", "voicelive"}, VLSilent: recArm{"b", "voicelive"}, Speaker: fakeSpeaker{},
		TTS:   map[string]tts.Synthesizer{"sdk": synthesizer, "rest": synthesizer},
		Synth: &fakePCM{}, Runner: NewRunner(tally, nil), Cap: c, Clock: virtualClock(), CacheDir: dir,
	}
	return b, cp
}

func testCorpus() Corpus {
	mk := func(id string) Clip { c := testClip(); c.ID = id; return c }
	return Corpus{
		S2:   []Clip{mk("HQTV/arctic_a0005"), mk("PNV/arctic_a0452"), mk("THV/arctic_a0452"), mk("HQTV/arctic_a0452"), mk("BWC/arctic_a0005")},
		Long: []Clip{mk("long/HQTV")},
	}
}

func TestPhasesProduceTheSpecifiedRuns(t *testing.T) {
	b, cp := newTestBench(t)
	corpus := testCorpus()
	if err := b.Phase1(context.Background(), corpus); err != nil {
		t.Fatal(err)
	}
	if err := b.Phase2(context.Background(), corpus); err != nil {
		t.Fatal(err)
	}
	_ = b.Cap.Close()
	d, err := ReadCapture(cp)
	if err != nil {
		t.Fatal(err)
	}
	count := map[string]int{}
	for _, r := range d.Runs {
		count[r.Arm+"/"+r.Scenario]++
	}
	// phase 1: a and a1 on S2 (5), S3 (1), S4 (3); phase 2: b on S2, S3, S4; a1 and b on S5 (3), S6 (6), S7 (3)
	want := map[string]int{"a/S2": 5, "a/S3": 1, "a/S4": 3, "a1/S2": 5, "a1/S3": 1, "a1/S4": 3, "b/S2": 5, "b/S3": 1, "b/S4": 3,
		"a1/S5": 3, "a1/S6": 6, "a1/S7": 3, "b/S5": 3, "b/S6": 6, "b/S7": 3}
	for k, v := range want {
		if count[k] != v {
			t.Errorf("%s: got %d runs, want %d", k, count[k], v)
		}
	}
	paths := map[string]int{}
	for _, r := range d.TTS {
		paths[r.Path]++
	}
	if paths["sdk"] != 6 || paths["rest"] != 6 || paths["voicelive"] != 6 {
		t.Fatalf("S8 runs %v", paths)
	}
}

func TestPhaseStopsAtTheBudgetAndSaysSo(t *testing.T) {
	b, _ := newTestBench(t)
	tiny, _ := NewTally(Caps{AudioSeconds: 2, Sessions: 3, USD: 5})
	b.Runner = NewRunner(tiny, nil)
	err := b.Phase1(context.Background(), testCorpus())
	if err == nil || !errors.Is(err, ErrOverBudget) {
		t.Fatalf("want ErrOverBudget, got %v", err)
	}
	if _, _, sessions, _ := tiny.Totals(); sessions > 3 {
		t.Fatalf("sessions %d exceed the cap", sessions)
	}
}
