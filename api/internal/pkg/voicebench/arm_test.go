package voicebench

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
)

type fakeSTT struct {
	text  string
	err   error
	calls int
	delay time.Duration
	clock *fakeClock
}

type fakeClock struct{ t time.Time }

func (c *fakeClock) now() time.Time { return c.t }

func (f *fakeSTT) Transcribe(context.Context, stt.Audio) (stt.Transcript, error) {
	f.calls++
	if f.clock != nil {
		f.clock.t = f.clock.t.Add(f.delay)
	}
	return stt.Transcript{Text: f.text}, f.err
}

func testClip() Clip {
	a := Concat(Silence(16000, 100), tone(16000, 800, 6000), Silence(16000, 100+TailMs))
	s, e, _ := SpeechSpan(a)
	return Clip{ID: "HQTV/arctic_a0005", Group: "vi", Audio: a, Reference: "will we ever forget it", StartMs: s, EoSMs: e}
}

func TestFastArmMarksAreOnTheClipClock(t *testing.T) {
	clock := &fakeClock{t: time.Unix(0, 0)}
	arm := &FastArm{STT: &fakeSTT{text: "will we ever forget it", delay: 700 * time.Millisecond, clock: clock}, Clock: clock.now}
	clip := testClip()
	run := arm.Run(context.Background(), Input{Clip: clip, Scenario: "S2"})
	if run.Status != StatusOK || run.Marks.Final != clip.EoSMs+700 {
		t.Fatalf("%+v", run)
	}
	if v, ok := run.Marks.FinalAfterEOS(); !ok || v != 700 {
		t.Fatalf("final after eos %d %v", v, ok)
	}
	if arm.Seconds(Input{Clip: clip}) > float64(clip.EoSMs+trailMs)/1000+0.001 {
		t.Fatal("the upload must stop shortly after the end of speech, not include the tail")
	}
}

func TestFastArmClassifiesFailures(t *testing.T) {
	arm := &FastArm{STT: &fakeSTT{err: stt.ErrNoSpeech}}
	if r := arm.Run(context.Background(), Input{Clip: testClip()}); r.Status != StatusNoSpeech {
		t.Fatalf("%+v", r)
	}
	arm = &FastArm{STT: &fakeSTT{err: errors.New("boom")}}
	if r := arm.Run(context.Background(), Input{Clip: testClip()}); r.Status != StatusError || r.Reason != "other" {
		t.Fatalf("%+v", r)
	}
}

type quotaArm struct{ calls int }

func (q *quotaArm) Name() string          { return "a" }
func (q *quotaArm) Kind() string          { return "fast" }
func (q *quotaArm) Seconds(Input) float64 { return 1 }
func (q *quotaArm) Run(context.Context, Input) Run {
	q.calls++
	return Run{Status: StatusError, Reason: "quota"}
}

func TestRunnerStopsAnArmAfterQuotaAndHonoursBudget(t *testing.T) {
	tally, _ := NewTally(Caps{AudioSeconds: 100, Sessions: 3, USD: 5})
	r := NewRunner(tally, nil)
	arm := &quotaArm{}
	r.Do(context.Background(), arm, Input{Clip: testClip()})
	second := r.Do(context.Background(), arm, Input{Clip: testClip()})
	if arm.calls != 1 || second.Status != StatusUnattempted || second.Reason != "arm_stopped" {
		t.Fatalf("calls=%d second=%+v", arm.calls, second)
	}
	// budget: sessions cap 3 reached by another arm
	small, _ := NewTally(Caps{AudioSeconds: 1, Sessions: 5, USD: 5})
	r2 := NewRunner(small, nil)
	arm2 := &quotaArm{}
	r2.Do(context.Background(), arm2, Input{Clip: testClip()})
	if run := r2.Do(context.Background(), &okArm{}, Input{Clip: testClip()}); run.Status != StatusUnattempted || run.Reason != "budget" {
		t.Fatalf("%+v", run)
	}
}

type okArm struct{}

func (okArm) Name() string                   { return "b" }
func (okArm) Kind() string                   { return "fast" }
func (okArm) Seconds(Input) float64          { return 1 }
func (okArm) Run(context.Context, Input) Run { return Run{Status: StatusOK} }

func TestRunnerSpacesRequests(t *testing.T) {
	tally, _ := NewTally(Caps{AudioSeconds: 100, Sessions: 5, USD: 5})
	r := NewRunner(tally, map[string]time.Duration{"b": time.Hour})
	var slept time.Duration
	r.Sleep = func(_ context.Context, d time.Duration) { slept += d }
	r.Do(context.Background(), okArm{}, Input{Clip: testClip()})
	r.Do(context.Background(), okArm{}, Input{Clip: testClip()})
	if slept < 59*time.Minute {
		t.Fatalf("second start must wait, slept %v", slept)
	}
}
