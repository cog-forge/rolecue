package voicebench

import (
	"context"
	"errors"
	"sync"
	"time"
)

// Run statuses.
const (
	StatusOK          = "ok"
	StatusNoSpeech    = "no_speech"
	StatusTimeout     = "timeout"
	StatusError       = "error"
	StatusUnattempted = "unattempted"
)

// Run is the record of one clip through one arm.
type Run struct {
	Arm, Scenario, ClipID, Group string
	Repeat                       int
	Marks                        Marks
	Events                       []Event
	Hypothesis                   string
	Reference                    string
	Status                       string
	Reason                       string // a classified reason, never provider text
	AudioSeconds                 float64
	Visemes                      []Viseme
	ReplyAudioMs                 int64
	AudioInTokens, AudioOutTok   int
	Note                         string
	ClipSHA                      string
}

// Input is what an arm is asked to do.
type Input struct {
	Clip     Clip
	Scenario string
	Repeat   int
	OnsetMs  int64 // S5: where the overlapping candidate speech starts
}

// Arm is one measured path. Implementations never return an error: a failure is a Run with a status.
type Arm interface {
	Name() string
	// Kind is the price kind of one call: fast, stream or voicelive.
	Kind() string
	// Seconds is the audio the arm will send for the input, for the budget.
	Seconds(Input) float64
	Run(context.Context, Input) Run
}

// Runner applies the budget and the pacing to arms and collects the runs. Live calls are sequential: the
// free Speech tier allows one concurrent real-time request.
type Runner struct {
	Tally    *Tally
	Interval map[string]time.Duration // minimum spacing between starts, per arm
	Sleep    func(context.Context, time.Duration)

	mu    sync.Mutex
	last  map[string]time.Time
	stops map[string]bool
	Runs  []Run
}

// NewRunner returns a Runner with real sleeping.
func NewRunner(t *Tally, interval map[string]time.Duration) *Runner {
	return &Runner{Tally: t, Interval: interval, Sleep: sleepCtx, last: map[string]time.Time{}, stops: map[string]bool{}}
}

func sleepCtx(ctx context.Context, d time.Duration) {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
	case <-t.C:
	}
}

// Do runs one input on one arm and records it. After a quota error the arm is stopped: its remaining inputs
// are recorded as unattempted, never as data.
func (r *Runner) Do(ctx context.Context, arm Arm, in Input) Run {
	base := Run{Arm: arm.Name(), Scenario: in.Scenario, ClipID: in.Clip.ID, Group: in.Clip.Group, Repeat: in.Repeat, Reference: in.Clip.Reference,
		Marks: NewMarks(in.Clip.StartMs, in.Clip.EoSMs)}
	r.mu.Lock()
	stopped := r.stops[arm.Name()]
	r.mu.Unlock()
	if stopped {
		base.Status, base.Reason = StatusUnattempted, "arm_stopped"
		return r.record(base)
	}
	secs := arm.Seconds(in)
	usd, err := CallUSD(arm.Kind(), secs, 0)
	if err == nil {
		err = r.Tally.Charge(Charge{Label: arm.Name() + " " + in.Scenario + " " + in.Clip.ID, AudioSeconds: secs, USD: usd})
	}
	if err != nil {
		base.Status, base.Reason = StatusUnattempted, "budget"
		if !errors.Is(err, ErrOverBudget) {
			base.Reason = "price"
		}
		return r.record(base)
	}
	if wait := r.wait(arm.Name()); wait > 0 {
		r.Sleep(ctx, wait)
	}
	r.mu.Lock()
	r.last[arm.Name()] = time.Now()
	r.mu.Unlock()
	run := arm.Run(ctx, in)
	run.AudioSeconds = secs
	run.ClipSHA = in.Clip.SHA256
	if run.Reason == "quota" {
		r.mu.Lock()
		r.stops[arm.Name()] = true
		r.mu.Unlock()
	}
	return r.record(run)
}

func (r *Runner) wait(arm string) time.Duration {
	r.mu.Lock()
	defer r.mu.Unlock()
	gap, ok := r.Interval[arm]
	if !ok || r.last[arm].IsZero() {
		return 0
	}
	return max(0, gap-time.Since(r.last[arm]))
}

func (r *Runner) record(run Run) Run {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.Runs = append(r.Runs, run)
	return run
}
