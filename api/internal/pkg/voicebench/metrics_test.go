package voicebench

import (
	"math"
	"testing"
)

func TestMarksAndSummary(t *testing.T) {
	m := NewMarks(300, 2000)
	if _, ok := m.FinalAfterEOS(); ok {
		t.Fatal("unset final must not produce a latency")
	}
	m.Final, m.ReplyStart, m.FirstPartial = 2450, 3600, 900
	if v, _ := m.FinalAfterEOS(); v != 450 {
		t.Fatalf("final after eos = %d", v)
	}
	if v, _ := m.ReplyAfterEOS(); v != 1600 {
		t.Fatalf("reply after eos = %d", v)
	}
	if v, _ := m.FirstPartialAfterStart(); v != 600 {
		t.Fatalf("first partial = %d", v)
	}
	if s := Summarize(nil); s.N != 0 {
		t.Fatal("empty summary")
	}
	if s := Summarize([]int64{5}); s.Median != 5 || s.HasP95 {
		t.Fatalf("n=1: %+v", s)
	}
	if s := Summarize([]int64{10, 20, 30, 40}); s.Median != 25 || s.Min != 10 || s.Max != 40 {
		t.Fatalf("even median: %+v", s)
	}
	vals := make([]int64, 20)
	for i := range vals {
		vals[i] = int64(i + 1)
	}
	if s := Summarize(vals); !s.HasP95 || s.P95 != 19 {
		t.Fatalf("p95 of 1..20 = %+v", s)
	}
}

func TestEventCounters(t *testing.T) {
	ev := []Event{{"speech_start", 100, ""}, {"partial", 200, "so"}, {"final", 900, "so we"}, {"final", 2500, "so we retry"}}
	if !Interrupted(ev) || Interrupted([]Event{{"partial", 1, ""}, {"speech_end", 2, ""}}) {
		t.Fatal("interrupted logic")
	}
	if n := PrematureFinals(ev, 2000); n != 1 {
		t.Fatalf("premature = %d", n)
	}
	if d, ok := BargeInDelay(ev, 60); !ok || d != 40 {
		t.Fatalf("barge delay %d %v", d, ok)
	}
	if _, ok := BargeInDelay([]Event{{"partial", 1, "x"}}, 0); ok {
		t.Fatal("no speech-start means no delay")
	}
	if JoinFinals(ev) != "so we so we retry" {
		t.Fatalf("join = %q", JoinFinals(ev))
	}
	if n := PartialChanges([]Event{{"partial", 1, "a b"}, {"partial", 2, "a c d"}, {"partial", 3, "a c d e"}}); n != 1 {
		t.Fatalf("changes = %d", n)
	}
}

func TestCheckVisemes(t *testing.T) {
	good := []Viseme{{0, 0}, {100, 2}, {300, 21}, {900, 0}}
	c := CheckVisemes(good, 1000, nil)
	if !c.Pass || !c.Monotonic || c.DriftMs != 100 {
		t.Fatalf("%+v", c)
	}
	if c := CheckVisemes([]Viseme{{500, 1}, {100, 2}}, 600, nil); c.Monotonic || c.Pass {
		t.Fatal("non-monotonic must fail")
	}
	if c := CheckVisemes(nil, 500, nil); c.Pass || c.Count != 0 {
		t.Fatal("empty must fail")
	}
	if c := CheckVisemes(good, 3000, nil); c.Pass {
		t.Fatal("drift over the limit must fail")
	}
	// loud where the mouth is open, quiet where it is closed -> positive correlation
	env := make([]float64, 50)
	for i := range env {
		if i >= 5 && i < 15 {
			env[i] = 1000
		}
	}
	c = CheckVisemes([]Viseme{{0, 0}, {100, 2}, {300, 21}, {1000, 0}}, 1000, env)
	if !c.HasCorr || c.Correlation < 0.8 {
		t.Fatalf("correlation %+v", c)
	}
}

func TestScenarioBuilders(t *testing.T) {
	speech := tone(16000, 2000, 8000)
	paused, eos := WithPause(speech, 1500)
	if d := paused.DurationMs(); d != 2000+1500 {
		t.Fatalf("duration %d", d)
	}
	if eos < 3400 || eos > 3520 {
		t.Fatalf("eos after pause = %d", eos)
	}
	long, start, end := LongAnswer([]Audio{speech, speech}, []int64{800})
	if long.DurationMs() != 4800 || start > 40 || end < 4780 {
		t.Fatalf("long %d %d %d", long.DurationMs(), start, end)
	}
	e := Echo(speech, -12, 80)
	if e.DurationMs() != 2080 || e.Samples[int(80*16)+8] == 0 && e.Samples[int(80*16)+20] == 0 {
		t.Fatalf("echo %d", e.DurationMs())
	}
	if a, b := NoiseBurst(16000, 200, 7), NoiseBurst(16000, 200, 7); a.Samples[100] != b.Samples[100] {
		t.Fatal("seeded noise must repeat")
	}
	if rn := RoomNoise(16000, 500, 3, 300); math.Abs(float64(rn.Samples[4000])) > 32000 {
		t.Fatal("room noise clipped")
	}
	if m := speech.Mix(tone(16000, 500, 1000), 1800); m.DurationMs() != 2300 {
		t.Fatalf("mix %d", m.DurationMs())
	}
}
