package service

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

// recordingJob records the clock each pass receives and returns the scripted errors, one per pass, then
// nil.
type recordingJob struct {
	nows   chan time.Time
	errs   []error
	passes atomic.Int32
}

func (j *recordingJob) AutoRejectExpired(_ context.Context, now time.Time) (int, error) {
	index := int(j.passes.Add(1)) - 1
	select {
	case j.nows <- now:
	default:
	}
	if index < len(j.errs) {
		return 0, j.errs[index]
	}
	return 0, nil
}

func newRecordingJob(errs ...error) *recordingJob {
	return &recordingJob{nows: make(chan time.Time, 64), errs: errs}
}

// runAsync runs the runner in a goroutine and reports when Run returns.
func runAsync(ctx context.Context, runner *ExpiryRunner, interval time.Duration, now func() time.Time) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		runner.Run(ctx, interval, now)
		close(done)
	}()
	return done
}

func TestExpiryRunnerRunsOnTheClockAndStopsOnCancel(t *testing.T) {
	base := time.Date(2026, 10, 3, 12, 0, 0, 0, time.UTC)
	var ticks atomic.Int64
	clock := func() time.Time { return base.Add(time.Duration(ticks.Add(1)) * time.Hour) }
	job := newRecordingJob()
	runner, err := NewExpiryRunner(job)
	if err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	done := runAsync(ctx, runner, time.Millisecond, clock)

	var previous time.Time
	for i := 0; i < 3; i++ {
		select {
		case now := <-job.nows:
			if !now.After(previous) {
				t.Fatalf("pass %d got clock %s after %s, want strictly increasing", i, now, previous)
			}
			previous = now
		case <-time.After(5 * time.Second):
			t.Fatalf("only %d passes ran before the timeout", i)
		}
	}

	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Run did not return after the context was cancelled")
	}
}

func TestExpiryRunnerKeepsRunningAfterAFailedPass(t *testing.T) {
	job := newRecordingJob(errors.New("database unavailable"))
	runner, err := NewExpiryRunner(job)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := runAsync(ctx, runner, time.Millisecond, time.Now)

	deadline := time.After(5 * time.Second)
	for job.passes.Load() < 3 {
		select {
		case <-deadline:
			t.Fatalf("passes after a failure = %d, want the runner to keep ticking", job.passes.Load())
		case <-time.After(time.Millisecond):
		}
	}
	cancel()
	<-done
}

func TestExpiryRunnerDoesNothingWithANonPositiveInterval(t *testing.T) {
	job := newRecordingJob()
	runner, err := NewExpiryRunner(job)
	if err != nil {
		t.Fatal(err)
	}
	done := runAsync(context.Background(), runner, 0, time.Now)
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("a zero interval must return at once")
	}
	if job.passes.Load() != 0 {
		t.Fatalf("passes = %d, want none", job.passes.Load())
	}
}

func TestNewExpiryRunnerRequiresAJob(t *testing.T) {
	if _, err := NewExpiryRunner(nil); err == nil {
		t.Fatal("a runner without a job must be refused")
	}
}

type panickingJob struct {
	passes atomic.Int32
}

func (j *panickingJob) AutoRejectExpired(_ context.Context, _ time.Time) (int, error) {
	if j.passes.Add(1) == 1 {
		panic("unexpected failure in expiry pass")
	}
	return 0, nil
}

func TestExpiryRunnerRecoversPanicAndKeepsRunning(t *testing.T) {
	job := &panickingJob{}
	runner, err := NewExpiryRunner(job)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := runAsync(ctx, runner, time.Millisecond, time.Now)

	deadline := time.After(5 * time.Second)
	for job.passes.Load() < 3 {
		select {
		case <-deadline:
			t.Fatalf("passes after a panic = %d, want runner to recover and continue", job.passes.Load())
		case <-time.After(time.Millisecond):
		}
	}
	cancel()
	<-done
}

type deadlineInspectingJob struct {
	hasDeadline atomic.Bool
	got         chan struct{}
}

func (j *deadlineInspectingJob) AutoRejectExpired(ctx context.Context, _ time.Time) (int, error) {
	if _, ok := ctx.Deadline(); ok {
		j.hasDeadline.Store(true)
	}
	select {
	case j.got <- struct{}{}:
	default:
	}
	return 0, nil
}

func TestExpiryRunnerAppliesPerPassTimeout(t *testing.T) {
	job := &deadlineInspectingJob{got: make(chan struct{}, 1)}
	runner, err := NewExpiryRunner(job)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	runner.Start(ctx, time.Hour, time.Now)
	select {
	case <-job.got:
	case <-time.After(5 * time.Second):
		t.Fatal("expiry pass did not run")
	}
	cancel()
	stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer stopCancel()
	if err := runner.Stop(stopCtx); err != nil {
		t.Fatalf("Stop() = %v, want nil", err)
	}
	if !job.hasDeadline.Load() {
		t.Fatal("expiry pass received context without deadline")
	}
}

type blockingJob struct {
	started chan struct{}
	release chan struct{}
}

func (j *blockingJob) AutoRejectExpired(_ context.Context, _ time.Time) (int, error) {
	select {
	case j.started <- struct{}{}:
	default:
	}
	<-j.release
	return 0, nil
}

func TestExpiryRunnerStopWaitsForInFlightPass(t *testing.T) {
	job := &blockingJob{started: make(chan struct{}, 1), release: make(chan struct{})}
	runner, err := NewExpiryRunner(job)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	runner.Start(ctx, time.Hour, time.Now)
	<-job.started
	cancel()

	shortCtx, shortCancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer shortCancel()
	if err := runner.Stop(shortCtx); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Stop() while blocked = %v, want DeadlineExceeded", err)
	}

	close(job.release)
	stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer stopCancel()
	if err := runner.Stop(stopCtx); err != nil {
		t.Fatalf("Stop() after release = %v, want nil", err)
	}
}
