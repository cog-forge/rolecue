package aiusage

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

type fakeStore struct {
	mu       sync.Mutex
	inserted []Call
	finished []Completion
	refs     map[string]uuid.UUID
	err      error
	hang     bool
	ctxErrs  []error
}

func (f *fakeStore) wait(ctx context.Context) error {
	if f.hang {
		<-ctx.Done()
		return ctx.Err()
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ctxErrs = append(f.ctxErrs, ctx.Err())
	return f.err
}

func (f *fakeStore) Insert(ctx context.Context, c Call) error {
	if err := f.wait(ctx); err != nil {
		return err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.inserted = append(f.inserted, c)
	return nil
}

func (f *fakeStore) Finish(ctx context.Context, c Completion) error {
	if err := f.wait(ctx); err != nil {
		return err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.finished = append(f.finished, c)
	return nil
}

func (f *fakeStore) Defer(ctx context.Context, id uuid.UUID, ref string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.refs == nil {
		f.refs = map[string]uuid.UUID{}
	}
	f.refs[ref] = id
	return nil
}

func (f *fakeStore) FindByRef(_ context.Context, ref string) (Call, bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	id, ok := f.refs[ref]
	if !ok {
		return Call{}, false, nil
	}
	for _, c := range f.inserted {
		if c.ID == id {
			return c, true, nil
		}
	}
	return Call{}, false, nil
}

func with(store Store) context.Context {
	return WithRecorder(context.Background(), NewRecorder(store))
}

func TestNoRecorderIsANoOp(t *testing.T) {
	h := Start(context.Background(), "p", "m", "")
	h.Finish(context.Background(), Result{})
	h.Defer(context.Background(), "r")
	Resume(context.Background(), "r").Finish(context.Background(), Result{})
}

func TestStartAndFinishRecordOneCall(t *testing.T) {
	f := &fakeStore{}
	ctx := with(f)
	Start(ctx, "groq", "m", "eu").Finish(ctx, Result{Quantities: []Quantity{Count(InputTokens, 3)}, ProviderRequestID: "req"})
	if len(f.inserted) != 1 || len(f.finished) != 1 {
		t.Fatalf("inserted %d finished %d", len(f.inserted), len(f.finished))
	}
	c := f.finished[0]
	if c.Call.ID != f.inserted[0].ID || c.Status != StatusSucceeded || c.Call.Task != "unclassified" ||
		c.Call.Provider != "groq" || c.Call.Region != "eu" || c.ProviderRequestID != "req" || c.Call.SentAt.IsZero() || c.FinishedAt.IsZero() {
		t.Fatalf("%+v", c)
	}
}

func TestContextLabels(t *testing.T) {
	f := &fakeStore{}
	interview := uuid.New()
	ctx := WithOperation(WithInterview(with(f), interview))
	ctx = WithDefaultTask(WithTask(ctx, "input_check"), "question_bank")
	Start(ctx, "a", "m", "")
	Start(WithOperation(ctx), "a", "m", "")
	a, b := f.inserted[0], f.inserted[1]
	if a.Task != "input_check" || a.InterviewID != interview {
		t.Fatalf("%+v", a)
	}
	if a.OperationID == uuid.Nil || a.OperationID != b.OperationID || a.ID == b.ID {
		t.Fatalf("operation %s/%s ids %s/%s", a.OperationID, b.OperationID, a.ID, b.ID)
	}
	Start(WithDefaultTask(with(f), "question_bank"), "a", "m", "")
	if got := f.inserted[2]; got.Task != "question_bank" || got.OperationID == uuid.Nil {
		t.Fatalf("%+v", got)
	}
}

func TestHangingStoreHoldsTheCallerOnlyBriefly(t *testing.T) {
	f := &fakeStore{hang: true}
	ctx := with(f)
	start := time.Now()
	h := Start(ctx, "p", "m", "")
	if d := time.Since(start); d > 500*time.Millisecond {
		t.Fatalf("start took %s", d)
	}
	start = time.Now()
	h.Finish(ctx, Result{})
	if d := time.Since(start); d > 500*time.Millisecond {
		t.Fatalf("finish took %s", d)
	}
}

// slowStore commits the sent row late, after the caller has moved on.
type slowStore struct{ fakeStore }

func (s *slowStore) Insert(ctx context.Context, c Call) error {
	time.Sleep(400 * time.Millisecond)
	return s.fakeStore.Insert(ctx, c)
}

// A deferred call is found later by its key, so the key is only written once the sent row is there.
func TestDeferWaitsForASlowSentRow(t *testing.T) {
	s := &slowStore{}
	ctx := with(s)
	Start(ctx, "cu", "video", "").Defer(ctx, "video:slow")
	Resume(ctx, "video:slow").Finish(ctx, Result{})
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.inserted) != 1 || len(s.finished) != 1 {
		t.Fatalf("inserted %d finished %d", len(s.inserted), len(s.finished))
	}
}

func TestFinishAfterCancel(t *testing.T) {
	f := &fakeStore{}
	ctx, cancel := context.WithCancel(with(f))
	h := Start(ctx, "p", "m", "")
	cancel()
	h.Finish(ctx, Result{Err: ctx.Err()})
	if len(f.finished) != 1 || f.finished[0].Status != StatusUnknown || f.ctxErrs[1] != nil {
		t.Fatalf("finished %+v ctxErrs %v", f.finished, f.ctxErrs)
	}
}

func TestStoreErrorIsSwallowed(t *testing.T) {
	ctx := with(&fakeStore{err: errors.New("down")})
	Start(ctx, "p", "m", "").Finish(ctx, Result{})
}

func TestResumeFinishesTheDeferredCall(t *testing.T) {
	f := &fakeStore{}
	ctx := with(f)
	Start(ctx, "cu", "video", "").Defer(ctx, "video:abc")
	Resume(ctx, "video:abc").Finish(ctx, Result{Quantities: []Quantity{Count(ContextualizationTokens, 1)}})
	Resume(ctx, "video:other").Finish(ctx, Result{})
	if len(f.finished) != 1 || f.finished[0].Call.ID != f.inserted[0].ID {
		t.Fatalf("%+v", f.finished)
	}
}
