package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func TestNormalizeQuestionPatchDifficulty(t *testing.T) {
	raw := " Hard "
	patch, err := normalizeQuestionPatch(domain.QuestionPatch{Difficulty: &raw})
	if err != nil || patch.Difficulty == nil || *patch.Difficulty != domain.DifficultyHard {
		t.Fatalf("a difficulty-only edit = %+v, %v; want hard", patch.Difficulty, err)
	}
	for _, bad := range []string{"", "expert"} {
		value := bad
		_, err := normalizeQuestionPatch(domain.QuestionPatch{Difficulty: &value})
		assertCode(t, err, apperror.CodeValidation)
	}
}

func TestGeneratedDifficultyIsKeptAndAnEmptyOneIsMedium(t *testing.T) {
	repo := readyRepo()
	gen := &fakeGenerator{fn: func(int) (domain.GenerationCandidate, error) {
		batch := gradedBatch(3, nil)
		batch.Questions[0].Difficulty = domain.DifficultyEasy
		batch.Questions[1].Difficulty = domain.DifficultyHard
		return batch, nil
	}}
	got, err := newService(t, repo, gen, 0, 3).Generate(context.Background(), uuid.New(), "recruiter", uuid.New())
	if err != nil {
		t.Fatal(err)
	}
	want := []string{domain.DifficultyEasy, domain.DifficultyHard, domain.DifficultyMedium}
	for i, q := range got.Questions {
		if q.Difficulty != want[i] {
			t.Errorf("question %d difficulty = %q, want %q", i+1, q.Difficulty, want[i])
		}
	}
}

func TestListCarriesTheDifficultyGaps(t *testing.T) {
	repo := readyRepo()
	repo.gaps = []domain.DifficultyGap{{MetricID: uuid.New(), MetricName: "Depth", Missing: []string{domain.DifficultyHard}}}
	bank, err := newService(t, repo, &fakeGenerator{}, 0, 3).List(context.Background(), uuid.New(), "recruiter", uuid.New())
	if err != nil {
		t.Fatal(err)
	}
	if len(bank.DifficultyGaps) != 1 || bank.DifficultyGaps[0].MetricName != "Depth" {
		t.Fatalf("gaps = %+v", bank.DifficultyGaps)
	}
}
