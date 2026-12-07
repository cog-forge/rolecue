//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func TestStartReplayWorksAfterUsingTheLastBudgetCall(t *testing.T) {
	for _, kind := range []string{"practice", "recruitment"} {
		t.Run(kind, func(t *testing.T) {
			ctx, pool := openPool(t)
			s := newSeed(t, ctx, pool)
			candidate := s.user("candidate")
			s.wallet(candidate, 20)
			svc := newService(t, pool, 2)
			budget := llmbudget.New(llmbudget.NewPostgresStore(pool), 1)
			svc.SetLLMBudget(budget)
			profile, _ := s.confirmedProfile(candidate, 2)
			input := practiceInput(profile)
			if kind == "recruitment" {
				_, posting, _ := s.openPosting(slotOf(1), 2)
				input = recruitmentInput(s.eligibleApplication(posting, candidate))
			} else {
				input.IdempotencyKey = "last-budget-call"
			}
			first, created, err := svc.Create(ctx, candidate, "candidate", input)
			if err != nil || !created {
				t.Fatalf("first start: created=%v err=%v", created, err)
			}
			again, created, err := svc.Create(ctx, candidate, "candidate", input)
			if err != nil || created || again.ID != first.ID {
				t.Fatalf("replay after exhaustion: id=%s created=%v err=%v", again.ID, created, err)
			}
			if kind == "practice" {
				input.IdempotencyKey = "another-key"
				again, created, err = svc.Create(ctx, candidate, "candidate", input)
				if err != nil || created || again.ID != first.ID {
					t.Fatalf("unfinished practice: created=%v err=%v", created, err)
				}
			}
			if kind == "practice" {
				s.exec(`UPDATE public.interviews SET completed_at = now() WHERE id = $1`, first.ID)
				input.IdempotencyKey = "last-budget-call"
				again, created, err = svc.Create(ctx, candidate, "candidate", input)
				if err != nil || created || again.ID != first.ID {
					t.Fatalf("completed replay: created=%v err=%v", created, err)
				}
			}
			stranger := s.user("candidate")
			if err := budget.Consume(ctx, stranger); err != nil {
				t.Fatal(err)
			}
			_, _, err = svc.Create(ctx, stranger, "candidate", input)
			wantCode := apperror.CodeJDNotFound
			if kind == "recruitment" {
				wantCode = apperror.CodeApplicationNotFound
			}
			if !apperror.IsCode(err, wantCode) {
				t.Fatalf("foreign replay: %v, want %s", err, wantCode)
			}
			if kind == "recruitment" {
				// A recruitment start is paid for by the posting, so it never took a call of the budget.
				if got := s.count(`SELECT count(*) FROM public.llm_usage WHERE user_id = $1`, candidate); got != 0 {
					t.Fatalf("recruitment start left %d llm_usage rows, want 0", got)
				}
				return
			}
			other, _ := s.confirmedProfile(candidate, 2)
			_, _, err = svc.Create(ctx, candidate, "candidate", domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &other})
			if !apperror.IsCode(err, apperror.CodeLLMBudgetExceeded) {
				t.Fatalf("new start after exhaustion: %v", err)
			}
			if got := s.count(`SELECT calls FROM public.llm_usage WHERE user_id = $1`, candidate); got != 1 {
				t.Fatalf("budget calls=%d, want 1", got)
			}
		})
	}
}

// A candidate who spent the whole daily budget on practice can still start the recruitment interview a
// recruiter already paid for, and the start leaves the count where it was.
func TestRecruitmentStartIgnoresASpentBudget(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	candidate := s.user("candidate")
	svc := newService(t, pool, 2)
	budget := llmbudget.New(llmbudget.NewPostgresStore(pool), 1)
	svc.SetLLMBudget(budget)
	if err := budget.Consume(ctx, candidate); err != nil {
		t.Fatal(err)
	}
	if err := budget.Consume(ctx, candidate); !llmbudget.IsExceeded(err) {
		t.Fatalf("second consume = %v, want the budget spent", err)
	}
	_, posting, _ := s.openPosting(slotOf(1), 2)
	session, created, err := svc.Create(ctx, candidate, "candidate", recruitmentInput(s.eligibleApplication(posting, candidate)))
	if err != nil || !created {
		t.Fatalf("recruitment start with a spent budget: created=%v err=%v", created, err)
	}
	if session.Type != domain.TypeRecruitment {
		t.Fatalf("session type = %s, want recruitment", session.Type)
	}
	if got := s.count(`SELECT calls FROM public.llm_usage WHERE user_id = $1`, candidate); got != 1 {
		t.Fatalf("budget calls=%d, want 1: the recruitment start must not add to it", got)
	}
}
