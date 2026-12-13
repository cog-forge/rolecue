package domain

import (
	"reflect"
	"testing"

	"github.com/google/uuid"
)

func TestParseDifficulty(t *testing.T) {
	for raw, want := range map[string]string{"easy": DifficultyEasy, " Medium ": DifficultyMedium, "HARD": DifficultyHard} {
		if got, ok := ParseDifficulty(raw); !ok || got != want {
			t.Errorf("ParseDifficulty(%q) = %q, %v; want %q", raw, got, ok, want)
		}
	}
	for _, raw := range []string{"", "very hard", "expert", "1"} {
		if _, ok := ParseDifficulty(raw); ok {
			t.Errorf("ParseDifficulty(%q) accepted", raw)
		}
	}
}

func TestDifficultyOrMediumReadsAnOddLabelAsMedium(t *testing.T) {
	for raw, want := range map[string]string{"hard": DifficultyHard, "Easy": DifficultyEasy, "": DifficultyMedium, "advanced": DifficultyMedium} {
		if got := DifficultyOrMedium(raw); got != want {
			t.Errorf("DifficultyOrMedium(%q) = %q, want %q", raw, got, want)
		}
	}
}

// The revision covers the difficulty, so a stale draft cannot silently overwrite a step another tab changed.
func TestRevisionChangesWithTheDifficulty(t *testing.T) {
	id := uuid.New()
	medium := NewBankQuestion(id, "Why?", DifficultyMedium, nil, RubricState{}, nil)
	hard := NewBankQuestion(id, "Why?", DifficultyHard, nil, RubricState{}, nil)
	if medium.Revision == hard.Revision {
		t.Fatal("revision ignores the difficulty")
	}
	if hard.Difficulty != DifficultyHard {
		t.Fatalf("difficulty = %q", hard.Difficulty)
	}
}

func TestDifficultyGapsOf(t *testing.T) {
	full, partial, inactive, single := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	metrics := []MetricDifficulties{
		{MetricID: full, MetricName: "Accuracy", Difficulties: []string{DifficultyEasy, DifficultyHard, DifficultyMedium}},
		{MetricID: partial, MetricName: "Depth", Difficulties: []string{DifficultyMedium, DifficultyEasy}},
		{MetricID: inactive, MetricName: "Unweighted", Difficulties: []string{DifficultyMedium}},
		{MetricID: single, MetricName: "Clarity", Difficulties: []string{DifficultyHard}},
	}
	got := DifficultyGapsOf(metrics, []uuid.UUID{full, partial, single})
	want := []DifficultyGap{
		{MetricID: partial, MetricName: "Depth", Missing: []string{DifficultyHard}},
		{MetricID: single, MetricName: "Clarity", Missing: []string{DifficultyEasy, DifficultyMedium}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("gaps = %+v, want %+v", got, want)
	}
	if gaps := DifficultyGapsOf(nil, nil); gaps == nil || len(gaps) != 0 {
		t.Fatalf("no metrics must give an empty list for JSON, got %#v", gaps)
	}
}
