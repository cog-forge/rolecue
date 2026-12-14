package voicebench

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
	sttazure "github.com/cog-forge/rolecue/api/internal/pkg/stt/azure"
)

// trailMs of the clip after the end of speech that arm A still uploads: a recording stops a moment after
// the Candidate does.
const trailMs = 300

// FastArm is arm A: the whole recording goes to Fast Transcription once the Candidate has stopped, which
// is how the interview room works today. Marks are on the clip clock: the request starts at the end of
// speech, so Final is the end of speech plus the time the call took.
type FastArm struct {
	STT      stt.Transcriber
	Clock    func() time.Time
	Label    string // arm name in the capture; default "a"
	Resample int    // when set, the upload is resampled to this rate: a control for the 16 kHz the streaming arms get
}

func (a *FastArm) Name() string {
	if a.Label != "" {
		return a.Label
	}
	return "a"
}
func (a *FastArm) Kind() string { return "fast" }

func (a *FastArm) trimmed(in Input) Audio {
	end := in.Clip.EoSMs + trailMs
	n := min(len(in.Clip.Audio.Samples), in.Clip.Audio.msToSamples(end))
	au := Audio{Rate: in.Clip.Audio.Rate, Samples: in.Clip.Audio.Samples[:n]}
	if a.Resample > 0 {
		au = au.Resample(a.Resample)
	}
	return au
}

func (a *FastArm) Seconds(in Input) float64 { return float64(a.trimmed(in).DurationMs()) / 1000 }

func (a *FastArm) Run(ctx context.Context, in Input) Run {
	clock := a.Clock
	if clock == nil {
		clock = time.Now
	}
	run := Run{Arm: a.Name(), Scenario: in.Scenario, ClipID: in.Clip.ID, Group: in.Clip.Group, Repeat: in.Repeat,
		Reference: in.Clip.Reference, Marks: NewMarks(in.Clip.StartMs, in.Clip.EoSMs)}
	t0 := clock()
	tr, err := a.STT.Transcribe(ctx, stt.Audio{Data: a.trimmed(in).WAV(), MimeType: "audio/wav"})
	elapsed := clock().Sub(t0).Milliseconds()
	switch {
	case err == nil:
		run.Status, run.Hypothesis = StatusOK, tr.Text
		run.Marks.Final = in.Clip.EoSMs + elapsed
		run.Events = []Event{{Kind: "final", AtMs: run.Marks.Final, Text: tr.Text}}
	case errors.Is(err, stt.ErrNoSpeech):
		run.Status, run.Reason = StatusNoSpeech, "no_speech"
		run.Marks.Final = in.Clip.EoSMs + elapsed
	default:
		run.Status, run.Reason = StatusError, sttazure.FailureReason(err)
		if run.Reason == "timeout" {
			run.Status = StatusTimeout
		}
	}
	return run
}
