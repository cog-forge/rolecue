package domain

import (
	"slices"
	"testing"

	"github.com/google/uuid"
)

func TestFixedQuestions(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	bank := []SamplingQuestion{
		{ID: uuid.New(), Metrics: []uuid.UUID{a}},
		{ID: uuid.New(), Metrics: []uuid.UUID{a}},
		{ID: uuid.New(), Metrics: []uuid.UUID{a}},
		{ID: uuid.New(), Metrics: []uuid.UUID{b}},
	}
	first, err := FixedQuestions(bank, []uuid.UUID{a, b}, 2)
	if err != nil || len(first) != 2 || !slices.Contains(first, bank[3].ID) {
		t.Fatalf("got %v, %v: want two questions including the only one for the second metric", first, err)
	}
	again, _ := FixedQuestions(bank, []uuid.UUID{a, b}, 2)
	if !slices.Equal(first, again) {
		t.Fatalf("every Candidate must get the same questions: %v then %v", first, again)
	}
	// One question cannot cover two metrics: the set grows rather than refusing the Candidate.
	grown, err := FixedQuestions(bank, []uuid.UUID{a, b}, 1)
	if err != nil || len(grown) != 2 {
		t.Fatalf("got %v, %v, want 2 questions", grown, err)
	}
}
