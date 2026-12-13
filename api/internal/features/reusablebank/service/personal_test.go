package service

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/google/uuid"
)

func sp(s string) *string { return &s }

func TestSuggestFromNeighboursFollowsTheRecruitersOwnChoices(t *testing.T) {
	db, fe := uuid.New(), uuid.New()
	ns := []domain.Neighbour{
		{TopicID: db, TopicName: "Databases", QuestionType: sp("debugging"), Difficulty: sp("hard"), Tags: []string{"postgres", "indexing"}, Similarity: 0.6},
		{TopicID: db, TopicName: "Databases", QuestionType: sp("debugging"), Difficulty: sp("medium"), Tags: []string{"postgres", "slow-query"}, Similarity: 0.4},
		{TopicID: fe, TopicName: "Frontend", QuestionType: sp("conceptual"), Difficulty: sp("easy"), Tags: []string{"react"}, Similarity: 0.2},
		{TopicID: fe, TopicName: "Noise", Similarity: 0.05}, // too dissimilar, ignored
	}
	s := SuggestFromNeighbours(ns)
	if s.Count != 3 {
		t.Fatalf("count=%d want 3 (the 0.05 neighbour is noise)", s.Count)
	}
	if s.Topic == nil || s.Topic.TopicID != db || !s.Strong {
		t.Fatalf("topic should be Databases and strong: %+v", s)
	}
	if s.QuestionType == nil || *s.QuestionType != "debugging" {
		t.Fatalf("type: %v", s.QuestionType)
	}
	if s.Difficulty != nil {
		t.Fatalf("hard, medium and easy are split, so no difficulty is suggested: %v", *s.Difficulty)
	}
	if len(s.Tags) == 0 || s.Tags[0] != "postgres" {
		t.Fatalf("shared tag should come first: %v", s.Tags)
	}
}

func TestSuggestFromNeighboursStaysSilentWhenNeighboursDisagree(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	s := SuggestFromNeighbours([]domain.Neighbour{
		{TopicID: a, Similarity: 0.3, Difficulty: sp("easy")},
		{TopicID: b, Similarity: 0.3, Difficulty: sp("hard")},
	})
	if s.Topic != nil || s.Difficulty != nil || s.Strong {
		t.Fatalf("a split vote must not suggest anything: %+v", s)
	}
	if got := SuggestFromNeighbours(nil); got.Count != 0 || got.Topic != nil {
		t.Fatalf("no neighbours, no suggestion: %+v", got)
	}
}
