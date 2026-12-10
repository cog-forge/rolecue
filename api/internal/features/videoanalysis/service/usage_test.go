package service

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/contentunderstanding"
)

type memStore struct {
	inserted []aiusage.Call
	finished []aiusage.Completion
	refs     map[string]aiusage.Call
}

func (s *memStore) Insert(_ context.Context, c aiusage.Call) error {
	s.inserted = append(s.inserted, c)
	return nil
}
func (s *memStore) Finish(_ context.Context, c aiusage.Completion) error {
	s.finished = append(s.finished, c)
	return nil
}
func (s *memStore) Defer(_ context.Context, id uuid.UUID, ref string) error {
	for _, c := range s.inserted {
		if c.ID == id {
			if s.refs == nil {
				s.refs = map[string]aiusage.Call{}
			}
			s.refs[ref] = c
		}
	}
	return nil
}
func (s *memStore) FindByRef(_ context.Context, ref string) (aiusage.Call, bool, error) {
	c, ok := s.refs[ref]
	return c, ok, nil
}

func recorded(s *memStore) context.Context {
	return aiusage.WithRecorder(context.Background(), aiusage.NewRecorder(s))
}

const operationURL = "https://x.example/contentunderstanding/analyzerResults/op1"

func TestThreePollsRecordOnce(t *testing.T) {
	repo := queued(t0)
	analyzer := &fakeAnalyzer{operation: operationURL, outcome: contentunderstanding.Outcome{State: contentunderstanding.Running}}
	svc := newService(t, repo, &fakeRecordings{link: "https://bucket.example/v"}, analyzer)
	store := &memStore{}
	ctx := recorded(store)
	for i := range 3 { // start, then two polls of a running analysis
		if _, err := svc.Process(ctx, t0.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	analyzer.outcome = contentunderstanding.Outcome{State: contentunderstanding.Succeeded, Result: contentunderstanding.Result{
		Summary: "ok",
		Usage: contentunderstanding.Usage{VideoHours: 0.01, ContextualizationToken: 100, InputTokens: 200, OutputTokens: 30,
			Models: []contentunderstanding.ModelTokens{{Model: "gpt-5.4", Input: 200, Output: 30}}},
	}}
	for range 2 { // the finishing poll, then a pass with nothing left open
		if _, err := svc.Process(ctx, t0.Add(time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	if len(store.inserted) != 1 || len(store.finished) != 1 {
		t.Fatalf("inserted %d finished %d", len(store.inserted), len(store.finished))
	}
	got := store.finished[0]
	if got.Status != aiusage.StatusSucceeded || got.Call.Task != "video_analysis" || got.Call.InterviewID != repo.row.InterviewID ||
		got.Call.Provider != "azure_content_understanding" || got.Call.Model != "video" {
		t.Fatalf("%+v", got)
	}
	want := []aiusage.Quantity{
		{Meter: aiusage.VideoSeconds, Thousandths: 36_000},
		{Meter: aiusage.ContextualizationTokens, Thousandths: 100_000},
		{Meter: aiusage.InputTokens, Thousandths: 200_000, RateProvider: "azure_foundry", RateModel: "gpt-5.4"},
		{Meter: aiusage.OutputTokens, Thousandths: 30_000, RateProvider: "azure_foundry", RateModel: "gpt-5.4"},
	}
	if len(got.Quantities) != len(want) {
		t.Fatalf("%+v", got.Quantities)
	}
	for i, q := range want {
		if got.Quantities[i] != q {
			t.Errorf("quantity %d = %+v, want %+v", i, got.Quantities[i], q)
		}
	}
}

func TestStartFailureIsRecorded(t *testing.T) {
	for status, want := range map[int]aiusage.Status{400: aiusage.StatusFailed, 500: aiusage.StatusUnknown} {
		analyzer := &fakeAnalyzer{startErr: &contentunderstanding.Error{Op: "start", Status: status}}
		svc := newService(t, queued(t0), &fakeRecordings{link: "l"}, analyzer)
		store := &memStore{}
		_, _ = svc.Process(recorded(store), t0)
		if len(store.finished) != 1 || store.finished[0].Status != want {
			t.Errorf("%d: %+v", status, store.finished)
		}
	}
}

func TestTimedOutAnalysisIsUnknown(t *testing.T) {
	analyzer := &fakeAnalyzer{operation: operationURL, outcome: contentunderstanding.Outcome{State: contentunderstanding.Running}}
	svc := newService(t, queued(t0), &fakeRecordings{link: "l"}, analyzer)
	store := &memStore{}
	ctx := recorded(store)
	if _, err := svc.Process(ctx, t0); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Process(ctx, t0.Add(24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if len(store.finished) != 1 || store.finished[0].Status != aiusage.StatusUnknown || store.finished[0].Reason == "" {
		t.Fatalf("%+v", store.finished)
	}
}

// An analyzer reply without a usage block must not read as a free analysis.
func TestAnalysisWithoutUsageIsMissingUsage(t *testing.T) {
	analyzer := &fakeAnalyzer{operation: operationURL, outcome: contentunderstanding.Outcome{State: contentunderstanding.Succeeded,
		Result: contentunderstanding.Result{Summary: "ok"}}}
	svc := newService(t, queued(t0), &fakeRecordings{link: "l"}, analyzer)
	store := &memStore{}
	ctx := recorded(store)
	for range 2 {
		if _, err := svc.Process(ctx, t0); err != nil {
			t.Fatal(err)
		}
	}
	if len(store.finished) != 1 || store.finished[0].Status != aiusage.StatusMissingUsage {
		t.Fatalf("%+v", store.finished)
	}
}
