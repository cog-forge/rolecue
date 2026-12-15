package voicebench

import (
	"bytes"
	"errors"
	"math"
	"strings"
	"testing"
)

func tone(rate int, ms int64, amp float64) Audio {
	a := Audio{Rate: rate, Samples: make([]int16, int(ms)*rate/1000)}
	for i := range a.Samples {
		a.Samples[i] = int16(amp * math.Sin(2*math.Pi*440*float64(i)/float64(rate)))
	}
	return a
}

func TestSpeechSpan(t *testing.T) {
	a := Concat(Silence(16000, 300), tone(16000, 1000, 8000), Silence(16000, 500))
	start, end, ok := SpeechSpan(a)
	if !ok || start < 280 || start > 320 || end < 1280 || end > 1320 {
		t.Fatalf("span = %d..%d ok=%v", start, end, ok)
	}
	// deterministic
	s2, e2, _ := SpeechSpan(a)
	if s2 != start || e2 != end {
		t.Fatal("not deterministic")
	}
	if _, _, ok := SpeechSpan(Silence(16000, 400)); ok {
		t.Fatal("silence must report no speech")
	}
}

func TestWAVRoundTripAndResample(t *testing.T) {
	a := tone(44100, 500, 5000)
	back, err := ReadWAV(a.WAV())
	if err != nil || back.Rate != 44100 || len(back.Samples) != len(a.Samples) || back.Samples[100] != a.Samples[100] {
		t.Fatalf("round trip failed: %v", err)
	}
	r := a.Resample(16000)
	if d := r.DurationMs(); d < 495 || d > 500 {
		t.Fatalf("resampled duration %d ms", d)
	}
	if _, err := ReadWAV([]byte("nope")); err == nil {
		t.Fatal("expected error")
	}
}

func TestBudgetRefusesBeforeSpending(t *testing.T) {
	if _, err := NewTally(Caps{AudioSeconds: 10}); err == nil {
		t.Fatal("all three caps are required")
	}
	tl, _ := NewTally(Caps{AudioSeconds: 10, Sessions: 2, USD: 1})
	if err := tl.Charge(Charge{Label: "a", AudioSeconds: 6, USD: 0.1}); err != nil {
		t.Fatal(err)
	}
	err := tl.Charge(Charge{Label: "b", AudioSeconds: 5})
	if !errors.Is(err, ErrOverBudget) {
		t.Fatalf("want over budget, got %v", err)
	}
	if audio, _, sessions, _ := tl.Totals(); audio != 6 || sessions != 1 {
		t.Fatalf("a refused call must not be recorded: %v %v", audio, sessions)
	}
	if err := tl.Charge(Charge{Label: "c", AudioSeconds: 1, USD: 2}); !errors.Is(err, ErrOverBudget) {
		t.Fatal("usd cap not enforced")
	}
	_ = tl.Charge(Charge{Label: "d", AudioSeconds: 1})
	if err := tl.Charge(Charge{Label: "e"}); !errors.Is(err, ErrOverBudget) {
		t.Fatal("session cap not enforced")
	}
	var buf bytes.Buffer
	if err := tl.CSV(&buf); err != nil || strings.Count(buf.String(), "\n") != 3 {
		t.Fatalf("csv rows: %q %v", buf.String(), err)
	}
}
