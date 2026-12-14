package voicebench

import (
	"context"
	"sync"
	"testing"
	"time"
)

type fakeStream struct {
	script []Event
	ch     chan Event
	writes int
	ended  bool
	sw     *Stopwatch
}

func newFakeStream(script []Event) *fakeStream {
	return &fakeStream{script: script, ch: make(chan Event, 64)}
}

func (f *fakeStream) Start(_ context.Context, sw *Stopwatch) error { f.sw = sw; return nil }
func (f *fakeStream) Write([]byte) error                           { f.writes++; return nil }
func (f *fakeStream) EndInput() error {
	f.ended = true
	for _, e := range f.script {
		f.ch <- e
	}
	f.ch <- Event{Kind: "session_end"}
	return nil
}
func (f *fakeStream) Events() <-chan Event { return f.ch }
func (f *fakeStream) Close()               {}

// fakeClock advances only when slept on.
func virtualClock() Clock {
	var mu sync.Mutex
	now := time.Unix(1000, 0)
	return Clock{
		Now: func() time.Time {
			mu.Lock()
			defer mu.Unlock()
			return now
		},
		Sleep: func(_ context.Context, d time.Duration) {
			mu.Lock()
			defer mu.Unlock()
			now = now.Add(d)
		},
	}
}

func TestPaceWritesAtRealTime(t *testing.T) {
	clock := virtualClock()
	sw := NewStopwatch(clock)
	pcm := make([]byte, 32000) // 1 s at 16 kHz mono
	var at []int64
	err := Pace(context.Background(), pcm, 32000, 100, clock, sw, func([]byte) error { at = append(at, sw.Ms()); return nil })
	if err != nil || len(at) != 10 {
		t.Fatalf("chunks=%d err=%v", len(at), err)
	}
	for i, ms := range at {
		if ms != int64(i*100) {
			t.Fatalf("chunk %d written at %d ms", i, ms)
		}
	}
}

func TestStreamArmDerivesMarksAndHypothesis(t *testing.T) {
	clip := testClip()
	sess := newFakeStream([]Event{
		{Kind: "speech_start", AtMs: 130},
		{Kind: "partial", AtMs: 600, Text: "will we"},
		{Kind: "partial", AtMs: 800, Text: "will we ever"},
		{Kind: "final", AtMs: clip.EoSMs + 420, Text: "will we ever forget it"},
	})
	arm := &StreamArm{Open: func(context.Context) (StreamSession, error) { return sess, nil }, CommitAtEOS: true, Clock: virtualClock()}
	run := arm.Run(context.Background(), Input{Clip: clip, Scenario: "S2"})
	if run.Status != StatusOK || run.Hypothesis != "will we ever forget it" {
		t.Fatalf("%+v", run)
	}
	if v, _ := run.Marks.FinalAfterEOS(); v != 420 {
		t.Fatalf("final after eos %d", v)
	}
	if run.Marks.FirstPartial != 600 || !sess.ended {
		t.Fatalf("marks %+v ended=%v", run.Marks, sess.ended)
	}
	wantSeconds := float64(clip.EoSMs+trailMs) / 1000
	if got := arm.Seconds(Input{Clip: clip}); got > wantSeconds+0.001 {
		t.Fatalf("commit mode must stop streaming after the end of speech: %v > %v", got, wantSeconds)
	}
	if full := (&StreamArm{}).Seconds(Input{Clip: clip}); full < float64(clip.Audio.DurationMs())/1000-0.001 {
		t.Fatalf("free mode streams the whole clip: %v", full)
	}
}

func TestStreamArmReportsQuotaAndNotBuilt(t *testing.T) {
	sess := newFakeStream([]Event{{Kind: "error", Text: "quota"}})
	arm := &StreamArm{Open: func(context.Context) (StreamSession, error) { return sess, nil }, Clock: virtualClock()}
	if run := arm.Run(context.Background(), Input{Clip: testClip()}); run.Status != StatusError || run.Reason != "quota" {
		t.Fatalf("%+v", run)
	}
	arm = &StreamArm{Open: func(context.Context) (StreamSession, error) { return nil, ErrNotBuilt }}
	if run := arm.Run(context.Background(), Input{Clip: testClip()}); run.Reason != "not_built" {
		t.Fatalf("%+v", run)
	}
}

func TestStreamArmDistractorWithEventsIsInterrupted(t *testing.T) {
	sess := newFakeStream([]Event{{Kind: "speech_start", AtMs: 200}})
	arm := &StreamArm{Open: func(context.Context) (StreamSession, error) { return sess, nil }, Clock: virtualClock()}
	run := arm.Run(context.Background(), Input{Clip: testClip(), Scenario: "S6"})
	if !Interrupted(run.Events) || run.Status != StatusOK {
		t.Fatalf("%+v", run)
	}
}
