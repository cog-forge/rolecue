package aiusage

import (
	"context"
	"sync/atomic"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
)

const (
	// writeTimeout bounds one ledger write.
	writeTimeout = time.Second
	// callerWait is how long a provider call waits for that write. A slower one carries on alone: a ledger must
	// never eat the time budget of the call it describes, or turn an answer already received into a timeout.
	callerWait = 200 * time.Millisecond
)

const unclassified = "unclassified"

// Recorder writes calls to a Store. A ledger failure is logged and never reaches the caller.
type Recorder struct {
	store Store
	now   func() time.Time
}

func NewRecorder(store Store) *Recorder { return &Recorder{store: store, now: time.Now} }

// defaultRecorder serves every adapter of the process, the way ai.sharedHealth does, so no adapter
// constructor needs to carry it.
var defaultRecorder atomic.Pointer[Recorder]

// SetDefault installs the process-wide recorder. Nil turns recording off.
func SetDefault(r *Recorder) { defaultRecorder.Store(r) }

type (
	recorderKey   struct{}
	taskKey       struct{}
	interviewKey  struct{}
	operationKey  struct{}
	actorUserKey  struct{}
	billedUserKey struct{}
)

// WithRecorder makes calls under ctx use r instead of the default.
func WithRecorder(ctx context.Context, r *Recorder) context.Context {
	return context.WithValue(ctx, recorderKey{}, r)
}

// WithTask names what the calls under ctx are for.
func WithTask(ctx context.Context, task string) context.Context {
	return context.WithValue(ctx, taskKey{}, task)
}

// WithDefaultTask names the task only when nothing outside already did.
func WithDefaultTask(ctx context.Context, task string) context.Context {
	if current, _ := ctx.Value(taskKey{}).(string); current != "" {
		return ctx
	}
	return WithTask(ctx, task)
}

// WithInterview attributes the calls under ctx to an interview session.
func WithInterview(ctx context.Context, id uuid.UUID) context.Context {
	return context.WithValue(ctx, interviewKey{}, id)
}

// WithUsers attributes the calls under ctx to an actor account and a billed account.
// Either ID may be uuid.Nil (for example, billedID = uuid.Nil for admin/system operations).
func WithUsers(ctx context.Context, actorID, billedID uuid.UUID) context.Context {
	ctx = context.WithValue(ctx, actorUserKey{}, actorID)
	return context.WithValue(ctx, billedUserKey{}, billedID)
}

// WithOperation gives the calls under ctx one correlation ID, keeping one already set.
func WithOperation(ctx context.Context) context.Context {
	if _, ok := ctx.Value(operationKey{}).(uuid.UUID); ok {
		return ctx
	}
	return context.WithValue(ctx, operationKey{}, uuid.New())
}

func recorderFrom(ctx context.Context) *Recorder {
	if r, ok := ctx.Value(recorderKey{}).(*Recorder); ok {
		return r
	}
	return defaultRecorder.Load()
}

// Handle is one started call.
type Handle struct {
	recorder *Recorder
	call     Call
	sent     <-chan struct{} // closed once the sent row has been written or given up on
}

// Start records that a request is about to be sent. It never returns nil.
func Start(ctx context.Context, provider, model, region string) *Handle {
	r := recorderFrom(ctx)
	if r == nil {
		return &Handle{}
	}
	c := Call{ID: uuid.New(), Provider: provider, Model: model, Region: region, Task: unclassified, SentAt: r.now().UTC()}
	if task, _ := ctx.Value(taskKey{}).(string); task != "" {
		c.Task = task
	}
	c.InterviewID, _ = ctx.Value(interviewKey{}).(uuid.UUID)
	c.ActorUserID, _ = ctx.Value(actorUserKey{}).(uuid.UUID)
	c.BilledUserID, _ = ctx.Value(billedUserKey{}).(uuid.UUID)
	if op, ok := ctx.Value(operationKey{}).(uuid.UUID); ok {
		c.OperationID = op
	} else {
		c.OperationID = uuid.New()
	}
	sent := r.write(ctx, func(ctx context.Context) error { return r.store.Insert(ctx, c) })
	await(sent, callerWait)
	return &Handle{recorder: r, call: c, sent: sent}
}

// Finish closes the call with what the provider billed.
func (h *Handle) Finish(ctx context.Context, result Result) {
	if h.recorder == nil {
		return
	}
	completion := Completion{
		Call: h.call, Status: StatusFor(result), Reason: result.Reason, ProviderRequestID: result.ProviderRequestID,
		FinishedAt: h.recorder.now().UTC(), Quantities: result.Quantities,
	}
	await(h.recorder.write(ctx, func(ctx context.Context) error { return h.recorder.store.Finish(ctx, completion) }), callerWait)
}

// Defer leaves the call open under an external operation key, for work that finishes in a later pass.
func (h *Handle) Defer(ctx context.Context, ref string) {
	if h.recorder == nil {
		return
	}
	// Only a background job defers a call, so it can wait: the key needs the sent row to land on.
	await(h.sent, writeTimeout)
	await(h.recorder.write(ctx, func(ctx context.Context) error { return h.recorder.store.Defer(ctx, h.call.ID, ref) }), writeTimeout)
}

// Resume returns the call left open under ref. When there is none, finishing the handle does nothing.
func Resume(ctx context.Context, ref string) *Handle {
	r := recorderFrom(ctx)
	if r == nil {
		return &Handle{}
	}
	var (
		call  Call
		found bool
	)
	done := r.write(ctx, func(ctx context.Context) (err error) {
		call, found, err = r.store.FindByRef(ctx, ref)
		return err
	})
	<-done // a job waits for the answer; the write's own timeout bounds it
	if !found {
		return &Handle{}
	}
	return &Handle{recorder: r, call: call}
}

// await waits for a write for at most limit. A nil channel is a write that never started.
func await(done <-chan struct{}, limit time.Duration) {
	if done == nil {
		return
	}
	timer := time.NewTimer(limit)
	defer timer.Stop()
	select {
	case <-done:
	case <-timer.C:
	}
}

// write runs one ledger write outside the request's cancellation, with its own bound, and returns a channel
// closed when it ends.
func (r *Recorder) write(ctx context.Context, fn func(context.Context) error) <-chan struct{} {
	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), writeTimeout)
	log, done := logger.FromContext(ctx), make(chan struct{})
	go func() {
		defer close(done)
		defer cancel()
		if err := fn(writeCtx); err != nil {
			log.Warn("ai usage could not be recorded", logger.Op("aiusage.write"), logger.Cause(err))
		}
	}()
	return done
}
