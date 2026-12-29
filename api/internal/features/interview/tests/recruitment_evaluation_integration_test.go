//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/repository"
	"github.com/google/uuid"
)

func (s *seed) evaluation(id uuid.UUID) (status string, attempts int32) {
	s.t.Helper()
	if err := s.pool.QueryRow(s.ctx, `SELECT evaluation_status, evaluation_attempts FROM public.interviews WHERE id = $1`, id).
		Scan(&status, &attempts); err != nil {
		s.t.Fatal(err)
	}
	return status, attempts
}

// The first completion of a recruitment session starts its evaluation. When that failed, or its run died, the
// Candidate's repeated completes change nothing and do not reveal it; only the System Handler retries.
func TestRepeatedRecruitmentCompleteNeverRetriesTheEvaluation(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, evaluator := lifecycleService(t, pool, 3)
	candidate := s.user("candidate")
	_, posting, _ := s.openPosting(slotOf(1), 3)
	session, _, err := svc.Create(ctx, candidate, "candidate", recruitmentInput(s.eligibleApplication(posting, candidate)))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AppendTurn(ctx, candidate, "candidate", session.ID, 1, "answer"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Complete(ctx, candidate, "candidate", session.ID); err != nil {
		t.Fatal(err)
	}
	waitEvaluation(t, evaluator, session.ID)
	if _, attempts := s.evaluation(session.ID); attempts != 1 {
		t.Fatalf("attempts after the first completion = %d, want 1", attempts)
	}

	for name, stored := range map[string]struct {
		status   string
		attempts int32
	}{
		"failed":               {"failed", 1},
		"run died":             {"pending", 1},
		"failed and exhausted": {"failed", domain.EvaluationMaxAttempts},
	} {
		s.exec(`UPDATE public.interviews SET evaluation_status = $2, evaluation_attempts = $3, evaluation_claimed_at = now() - interval '1 hour' WHERE id = $1`,
			session.ID, stored.status, stored.attempts)
		got, err := svc.Complete(ctx, candidate, "candidate", session.ID)
		if err != nil {
			t.Fatalf("%s: repeated complete = %v, want the ended session", name, err)
		}
		if got.CompletedAt == nil || got.EvaluationStatus == domain.EvaluationFailed {
			t.Errorf("%s: session = %+v, want it ended without a failed evaluation", name, got)
		}
		noMoreEvaluations(t, evaluator, session.ID)
		if status, attempts := s.evaluation(session.ID); status != stored.status || attempts != stored.attempts {
			t.Errorf("%s: stored evaluation = %s after %d attempts, want it untouched", name, status, attempts)
		}
	}

	// The last allowed run died: nothing will finish it, so the Recruiter must stop seeing it as pending.
	s.exec(`UPDATE public.interviews SET evaluation_status = 'pending', evaluation_attempts = $2 WHERE id = $1`, session.ID, domain.EvaluationMaxAttempts)
	if got, err := svc.Complete(ctx, candidate, "candidate", session.ID); err != nil || got.EvaluationStatus != domain.EvaluationCompleted {
		t.Errorf("complete after the last run died = %s, %v; want it to read as completed", got.EvaluationStatus, err)
	}
	if status, _ := s.evaluation(session.ID); status != "failed" {
		t.Errorf("stored evaluation = %s, want failed", status)
	}

	s.exec(`UPDATE public.interviews SET evaluation_status = 'failed', evaluation_attempts = 1 WHERE id = $1`, session.ID)
	if got, err := svc.Get(ctx, candidate, "candidate", session.ID); err != nil || got.EvaluationStatus != domain.EvaluationCompleted {
		t.Errorf("Get = %s, %v; want the failure masked as completed", got.EvaluationStatus, err)
	}
	if page := historyPage(t, ctx, svc, candidate, allPages(1, 20)); len(page.Items) != 1 ||
		page.Items[0].Status != domain.StatusCompleted || page.Items[0].EvaluationStatus != domain.EvaluationCompleted {
		t.Errorf("history = %+v, want the failure masked as completed", page.Items)
	}

	// The System Handler's retry, on this interview only: the job itself reads the whole shared database.
	result, err := repository.NewRepository(pool).End(ctx, domain.EndParams{
		CandidateID: candidate, ID: session.ID, Cause: domain.EndBySystem, RetryEvaluation: true})
	if err != nil || !result.StartEvaluation || result.EvaluationAttempt != 2 {
		t.Fatalf("system retry = %+v, %v; want attempt 2 claimed", result, err)
	}
}
