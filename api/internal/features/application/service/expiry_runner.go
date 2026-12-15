package service

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"go.uber.org/zap"
)

// ExpiryInterval is how often the expiry pass runs. The pass is one indexed query when nothing is due,
// so a minute keeps an expired Application rejected within a minute of its deadline.
const ExpiryInterval = time.Minute

// ExpiryRunTimeout bounds a single expiry pass so a stalled database lock cannot wedge the runner
// indefinitely. Kept below ExpiryInterval so normal runs finish before the next tick.
const ExpiryRunTimeout = 55 * time.Second

// ExpiryJob is one expiry pass. The application Service satisfies it.
type ExpiryJob interface {
	AutoRejectExpired(ctx context.Context, now time.Time) (int, error)
}

// ExpiryRunner runs the expiry pass on a ticker in this process. Several instances may run it: the
// pass takes an advisory lock, and an instance that finds it busy does nothing.
type ExpiryRunner struct {
	job        ExpiryJob
	runTimeout time.Duration
	wg         sync.WaitGroup
}

// NewExpiryRunner builds a runner for one expiry job.
func NewExpiryRunner(job ExpiryJob) (*ExpiryRunner, error) {
	if job == nil {
		return nil, fmt.Errorf("application expiry job is required")
	}
	return &ExpiryRunner{job: job, runTimeout: ExpiryRunTimeout}, nil
}

// Start runs the expiry pass in a tracked goroutine until ctx is cancelled. Call Stop on shutdown
// to wait for any pass in flight to finish cleanly.
func (r *ExpiryRunner) Start(ctx context.Context, interval time.Duration, now func() time.Time) {
	r.wg.Add(1)
	go func() {
		defer r.wg.Done()
		r.Run(ctx, interval, now)
	}()
}

// Stop waits until every run started via Start has exited, or until ctx is done.
func (r *ExpiryRunner) Stop(ctx context.Context) error {
	done := make(chan struct{})
	go func() {
		r.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Run runs the pass once at start, then on every interval tick, until ctx is done. now supplies the
// clock the pass compares deadlines with, so tests can drive it. A failed pass is logged, and the next
// tick tries again.
func (r *ExpiryRunner) Run(ctx context.Context, interval time.Duration, now func() time.Time) {
	if interval <= 0 {
		logger.FromContext(ctx).Error("application expiry interval must be positive", logger.Op("application.expiry"),
			zap.Duration("interval", interval))
		return
	}
	if now == nil {
		now = time.Now
	}
	r.runOnce(ctx, now)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			r.runOnce(ctx, now)
		}
	}
}

func (r *ExpiryRunner) runOnce(ctx context.Context, now func() time.Time) {
	if ctx.Err() != nil {
		return
	}
	log := logger.FromContext(ctx)
	// Recover panics without logging the panic value (it may carry sensitive fields), matching jobs.Runner.
	defer func() {
		if recover() != nil {
			log.Error("application expiry pass panicked", logger.Op("application.expiry"), zap.String("reason", "panic"))
		}
	}()
	timeout := r.runTimeout
	if timeout <= 0 {
		timeout = ExpiryRunTimeout
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	rejected, err := r.job.AutoRejectExpired(runCtx, now())
	if err != nil {
		log.Error("application expiry pass failed", logger.Op("application.expiry"), logger.Cause(err))
		return
	}
	if rejected > 0 {
		log.Info("expired applications rejected", logger.Op("application.expiry"), zap.Int("count", rejected))
	}
}
