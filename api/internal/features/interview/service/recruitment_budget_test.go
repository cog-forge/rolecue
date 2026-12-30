package service

import (
	"context"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

// A recruitment session was paid for by the recruiter's posting, so it never touches the candidate's daily
// AI budget: not when it starts, not for its follow-ups, not when a failed evaluation is retried. The same
// calls on a practice session still charge, so the exemption cannot leak to the other type.

func TestRecruitmentStartIsNotChargedEvenWhenTheBudgetIsSpent(t *testing.T) {
	repo := &fakeRepository{createSession: recruitmentSession(), createCreated: true}
	svc := newTestService(t, repo, Settings{})
	budget := &stubBudget{left: 0}
	svc.SetLLMBudget(budget)

	session, created, err := svc.Create(context.Background(), candidateID, "candidate",
		domain.CreateInput{Type: domain.TypeRecruitment, ApplicationID: &applicationID})
	if err != nil || !created || session.ID != sessionID {
		t.Fatalf("Create = %+v, created %v, err %v; want the recruitment session to start", session, created, err)
	}
	if budget.calls != 0 || budget.released != 0 {
		t.Fatalf("budget consumed %d times and released %d times; a recruitment start must not touch it", budget.calls, budget.released)
	}
}

func TestPracticeStartStillChargesTheBudget(t *testing.T) {
	repo := &fakeRepository{createSession: practiceSession(), createCreated: true}
	svc := newTestService(t, repo, Settings{})
	budget := &stubBudget{left: 5}
	svc.SetLLMBudget(budget)

	if _, _, err := svc.Create(context.Background(), candidateID, "candidate",
		domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profileID}); err != nil {
		t.Fatalf("Create: %v", err)
	}
	if budget.calls != 1 {
		t.Fatalf("budget consumed %d times, want 1 for a practice start", budget.calls)
	}
}

func TestRecruitmentFollowUpIsDecidedWithoutChargingTheBudget(t *testing.T) {
	decider := &scriptedDecider{proposal: domain.FollowUpProposal{FollowUp: true, Question: "Which algorithm would you pick for bursts?", Reason: "r"}}
	svc, repo := followUpService(t, decider, 1)
	repo.deliverDelivery.Type = domain.TypeRecruitment
	budget := &stubBudget{left: 0}
	svc.SetLLMBudget(budget)

	delivery, err := svc.FollowUp(context.Background(), candidateID, "candidate", sessionID)
	if err != nil || delivery.Question == nil {
		t.Fatalf("follow-up = %+v, %v; want a question even though the candidate's budget is spent", delivery, err)
	}
	if decider.calls != 1 || budget.calls != 0 {
		t.Fatalf("decider calls = %d, budget calls = %d; want 1 and 0", decider.calls, budget.calls)
	}
}

func TestRecruitmentEvaluationRetryIsNotChargedOrRefused(t *testing.T) {
	evaluator := newFakeEvaluator()
	repo := &fakeRepository{completeSession: recruitmentSession(), completeFirst: true, completeAttemptNo: 2,
		retryRefs: []domain.SessionRef{{ID: sessionID, CandidateID: candidateID}}}
	svc := newTestService(t, repo, Settings{})
	svc.SetEvaluator(evaluator)
	budget := &stubBudget{left: 0}
	svc.SetLLMBudget(budget)

	if _, err := svc.RetryEvaluations(context.Background(), time.Now()); err != nil {
		t.Fatalf("RetryEvaluations: %v; a recruitment retry must not be refused by the candidate's budget", err)
	}
	select {
	case <-evaluator.calls:
	case <-time.After(5 * time.Second):
		t.Fatal("the retried recruitment evaluation did not run")
	}
	if budget.calls != 0 || len(repo.released) != 0 {
		t.Fatalf("budget calls = %d, released claims = %d; want 0 and 0", budget.calls, len(repo.released))
	}
}
