package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
)

// N-6: a failed or orphaned evaluation is re-run by the System Handler, not only by a Candidate calling
// complete again. The retry goes through the one end path, so the repository's claim still gates each run.
func TestRetryEvaluationsStartsEveryClaimedEvaluation(t *testing.T) {
	first, second := uuid.New(), uuid.New()
	repo := &fakeRepository{
		completeSession: recruitmentSession(), completeFirst: true, completeAttemptNo: 2,
		retryRefs: []domain.SessionRef{{ID: first, CandidateID: candidateID}, {ID: second, CandidateID: candidateID}},
	}
	evaluator := newFakeEvaluator()
	svc := newTestService(t, repo, Settings{})
	svc.SetEvaluator(evaluator)

	started, err := svc.RetryEvaluations(context.Background(), time.Now())
	if err != nil || started != 2 {
		t.Fatalf("started=%d err=%v, want 2", started, err)
	}
	for range 2 {
		select {
		case <-evaluator.calls:
		case <-time.After(2 * time.Second):
			t.Fatal("evaluator was not started for a listed interview")
		}
	}
	for _, params := range repo.endParams {
		if params.CandidateID != candidateID || params.IdleBefore != nil || !params.RetryEvaluation {
			t.Fatalf("end params = %+v", params)
		}
	}
}

func TestRetryEvaluationsSkipsClaimsLostToAnotherRunAndIsolatesFailures(t *testing.T) {
	broken, lost := uuid.New(), uuid.New()
	repo := &fakeRepository{
		completeSession: recruitmentSession(), completeFirst: false,
		retryRefs: []domain.SessionRef{{ID: broken, CandidateID: candidateID}, {ID: lost, CandidateID: candidateID}},
		endErrs:   map[uuid.UUID]error{broken: errors.New("database unavailable")},
	}
	svc := newTestService(t, repo, Settings{})
	started, err := svc.RetryEvaluations(context.Background(), time.Now())
	if err == nil || started != 0 {
		t.Fatalf("started=%d err=%v, want 0 and the failure of the broken interview", started, err)
	}
	if repo.completeCalls != 2 {
		t.Fatalf("end calls = %d, want both listed interviews tried", repo.completeCalls)
	}

	listErr := errors.New("database unavailable")
	svc = newTestService(t, &fakeRepository{retryErr: listErr}, Settings{})
	if _, err := svc.RetryEvaluations(context.Background(), time.Now()); !errors.Is(err, listErr) {
		t.Fatalf("err = %v, want the list error", err)
	}
}
