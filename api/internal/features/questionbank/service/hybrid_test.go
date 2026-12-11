package service

import (
	"context"
	"testing"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type fakeBudgetGuard struct {
	consumed int
	released int
	err      error
}

func (g *fakeBudgetGuard) Consume(context.Context, uuid.UUID) error {
	if g.err != nil {
		return g.err
	}
	g.consumed++
	return nil
}
func (g *fakeBudgetGuard) Release(context.Context, uuid.UUID) error {
	g.released++
	return nil
}

func TestGenerateWithCountRespectsTargetAndBudgetGuard(t *testing.T) {
	t.Run("fills remaining to target_question_count", func(t *testing.T) {
		repo := readyRepo()
		target := int32(10)
		repo.posting.TargetQuestionCount = &target
		for i := 0; i < 6; i++ {
			repo.existing = append(repo.existing, domain.CoreQuestion{ID: uuid.New(), Content: "Existing " + subject(0, i)})
		}
		budget := &fakeBudgetGuard{}
		gen := &fakeGenerator{fn: func(int) (domain.GenerationCandidate, error) {
			return domain.GenerationCandidate{Questions: []domain.GeneratedQuestion{
				{Content: "New " + subject(1, 1)},
				{Content: "New " + subject(1, 2)},
				{Content: "New " + subject(1, 3)},
				{Content: "New " + subject(1, 4)},
			}}, nil
		}}
		svc := newService(t, repo, gen, 0, 20)
		svc.SetLLMBudget(budget)

		_, err := svc.GenerateWithCount(context.Background(), uuid.New(), "recruiter", uuid.New(), nil)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if gen.gotNum != 4 {
			t.Fatalf("requested count = %d, want 4 (10 - 6)", gen.gotNum)
		}
		if budget.consumed != 1 || budget.released != 0 {
			t.Fatalf("budget consumed=%d released=%d, want 1/0", budget.consumed, budget.released)
		}
	})

	t.Run("pre-LLM 409 does not consume daily LLM budget", func(t *testing.T) {
		repo := readyRepo()
		repo.posting.Status = "open"
		budget := &fakeBudgetGuard{}
		gen := &fakeGenerator{fn: func(int) (domain.GenerationCandidate, error) { return questionsOf(3), nil }}
		svc := newService(t, repo, gen, 0, 10)
		svc.SetLLMBudget(budget)

		_, err := svc.GenerateWithCount(context.Background(), uuid.New(), "recruiter", uuid.New(), nil)
		assertCode(t, err, apperror.CodeQuestionBankLocked)
		if budget.consumed != 0 {
			t.Fatalf("expected 0 budget consumed on locked posting, got %d", budget.consumed)
		}
	})

	t.Run("combined coverage counts existing posting questions plus newly generated ones", func(t *testing.T) {
		m1, m2 := uuid.New(), uuid.New()
		r2 := uuid.New()
		repo := readyRepo()
		repo.existing = []domain.CoreQuestion{{ID: uuid.New(), Content: "Existing covers m1 " + subject(2, 1)}}
		repo.existingCov = []evaluationdomain.CoverageQuestion{{ID: uuid.New(), Metrics: []uuid.UUID{m1}}}
		repo.active = []uuid.UUID{m1, m2}
		repo.catalog = []domain.RubricOption{{
			ID: r2, Name: "R2",
			Criteria: []domain.RubricOptionCriterion{{Name: "C2", Metric: "M2", MetricID: m2, MaxPoints: 5}},
		}}
		gen := &fakeGenerator{fn: func(int) (domain.GenerationCandidate, error) {
			ans := "Key point."
			return domain.GenerationCandidate{Questions: []domain.GeneratedQuestion{
				{Content: "Covers m2 " + subject(2, 2), RubricID: &r2, ExpectedAnswer: &ans},
			}}, nil
		}}
		svc := newService(t, repo, gen, 1, 10)
		count := 1
		_, err := svc.GenerateWithCount(context.Background(), uuid.New(), "recruiter", uuid.New(), &count)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if gen.calls != 1 {
			t.Fatalf("expected 1 call when existing+new cover all metrics, got %d", gen.calls)
		}
	})
}

func TestImportFromBankValidation(t *testing.T) {
	svc := newService(t, readyRepo(), &fakeGenerator{}, 0, 10)
	if _, err := svc.ImportFromBank(context.Background(), uuid.New(), "candidate", uuid.New(), []uuid.UUID{uuid.New()}); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Fatalf("expected FORBIDDEN, got %v", err)
	}
	if _, err := svc.ImportFromBank(context.Background(), uuid.New(), "recruiter", uuid.New(), nil); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("expected VALIDATION_ERROR for empty list, got %v", err)
	}
	tooMany := make([]uuid.UUID, domain.MaxImportPerCall+1)
	for i := range tooMany {
		tooMany[i] = uuid.New()
	}
	if _, err := svc.ImportFromBank(context.Background(), uuid.New(), "recruiter", uuid.New(), tooMany); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("expected VALIDATION_ERROR for >50 ids, got %v", err)
	}
}
