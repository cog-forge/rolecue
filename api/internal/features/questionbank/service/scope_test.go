package service

import (
	"context"
	"testing"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

type refuseAll struct{}

func (refuseAll) OutOfScope(_ context.Context, texts []string) []int {
	refused := make([]int, len(texts))
	for i := range texts {
		refused[i] = i
	}
	return refused
}

// WriteQuestion is what the add and edit endpoints call, so the scope rule has to hold there.
func TestWriteQuestionRefusesAnotherProfession(t *testing.T) {
	repo := &fakeRepository{}
	svc := newService(t, repo, &fakeGenerator{}, 0, 10)
	svc.SetScopeChecker(refuseAll{})
	content, existing := "How do you make a good pho broth?", uuid.New()
	for name, id := range map[string]*uuid.UUID{"add": nil, "edit": &existing} {
		_, err := svc.WriteQuestion(context.Background(), uuid.New(), "recruiter", uuid.New(), id, domain.QuestionPatch{Content: &content})
		if !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: err = %v, want VALIDATION_ERROR", name, err)
		}
	}
	if repo.opCalls != 0 {
		t.Fatalf("repository calls = %d, want none", repo.opCalls)
	}
}
