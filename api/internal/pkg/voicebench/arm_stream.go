package voicebench

import (
	"context"
	"errors"
	"time"
)

// StreamSession is one continuous-recognition session. The Speech SDK implements it behind the azure_sdk
// tag; tests implement it with a script. Events carry AtMs from the stopwatch given to Start.
type StreamSession interface {
	Start(ctx context.Context, sw *Stopwatch) error
	Write(chunk []byte) error
	// EndInput says the recording is over: the provider finalizes what it has.
	EndInput() error
	// Events yields speech_start, speech_end, partial, final, error (Text is the classified reason) and
	// session_end, which is always the last event.
	Events() <-chan Event
	Close()
}

// Opener creates a session.
type Opener func(ctx context.Context) (StreamSession, error)

// ErrNotBuilt is returned by the default build for an arm that needs the cgo Speech SDK.
var ErrNotBuilt = errors.New("voicebench: built without the azure_sdk tag")

// StreamArm is arm A1: the clip is streamed at real time into continuous recognition.
// With CommitAtEOS the recording stops shortly after the end of speech and the stream is closed, like a
// Candidate pressing stop (the design of KAN-388, same moment arm A uploads). Without it the whole clip,
// tail included, is streamed and the provider decides by itself when speech ended (turn-taking scenarios).
type StreamArm struct {
	Open        Opener
	CommitAtEOS bool
	Clock       Clock
	Settle      time.Duration // how long to wait for session_end after the audio, default 10 s
}

func (a *StreamArm) Name() string { return "a1" }
func (a *StreamArm) Kind() string { return "stream" }

func (a *StreamArm) audio(in Input) Audio {
	au := in.Clip.Audio.Resample(16000)
	if a.CommitAtEOS {
		n := min(len(au.Samples), au.msToSamples(in.Clip.EoSMs+trailMs))
		au.Samples = au.Samples[:n]
	}
	return au
}

func (a *StreamArm) Seconds(in Input) float64 { return float64(a.audio(in).DurationMs()) / 1000 }

func (a *StreamArm) Run(ctx context.Context, in Input) Run {
	run := Run{Arm: a.Name(), Scenario: in.Scenario, ClipID: in.Clip.ID, Group: in.Clip.Group, Repeat: in.Repeat,
		Reference: in.Clip.Reference, Marks: NewMarks(in.Clip.StartMs, in.Clip.EoSMs)}
	clock := a.Clock
	if clock.Now == nil {
		clock = RealClock()
	}
	settle := a.Settle
	if settle == 0 {
		settle = 10 * time.Second
	}
	sess, err := a.Open(ctx)
	if err != nil {
		run.Status, run.Reason = StatusError, "open"
		if errors.Is(err, ErrNotBuilt) {
			run.Reason = "not_built"
		}
		return run
	}
	defer sess.Close()
	sw := NewStopwatch(clock)
	if err := sess.Start(ctx, sw); err != nil {
		run.Status, run.Reason = StatusError, "start"
		return run
	}
	pcm := a.audio(in).PCM()
	if err := Pace(ctx, pcm, 32000, 100, clock, sw, sess.Write); err != nil {
		run.Status, run.Reason = StatusError, "write"
		return run
	}
	_ = sess.EndInput()
	deadline := time.NewTimer(settle)
	defer deadline.Stop()
	var errReason string
collect:
	for {
		select {
		case ev, ok := <-sess.Events():
			if !ok {
				break collect
			}
			if ev.Kind == "session_end" {
				break collect
			}
			if ev.Kind == "error" {
				errReason = ev.Text
				continue
			}
			run.Events = append(run.Events, ev)
		case <-deadline.C:
			errReason = "timeout"
			break collect
		case <-ctx.Done():
			errReason = "canceled"
			break collect
		}
	}
	fillFromEvents(&run)
	switch {
	case errReason != "" && run.Marks.Final == Unset:
		run.Status, run.Reason = StatusError, errReason
		if errReason == "timeout" {
			run.Status = StatusTimeout
		}
	case run.Marks.Final == Unset && !hasKind(run.Events, "speech_start") && !hasKind(run.Events, "partial"):
		run.Status, run.Reason = StatusNoSpeech, "no_speech"
	default:
		run.Status = StatusOK
	}
	return run
}

// fillFromEvents derives the marks and the hypothesis from the event list.
func fillFromEvents(run *Run) {
	for _, e := range run.Events {
		switch e.Kind {
		case "partial":
			if e.Text != "" && run.Marks.FirstPartial == Unset {
				run.Marks.FirstPartial = e.AtMs
			}
		case "final":
			if e.Text != "" {
				run.Marks.Final = e.AtMs
			}
		}
	}
	run.Hypothesis = JoinFinals(run.Events)
}

func hasKind(events []Event, kind string) bool {
	for _, e := range events {
		if e.Kind == kind {
			return true
		}
	}
	return false
}
