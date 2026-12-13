package ai

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/google/uuid"
)

func TestParseDuplicateJSONKeepsOnlyValidMatches(t *testing.T) {
	a, b, c := uuid.New(), uuid.New(), uuid.New()
	e1, e2 := uuid.New(), uuid.New()
	cands := []BankClassifyCandidate{{CoreQuestionID: a}, {CoreQuestionID: b}, {CoreQuestionID: c}}
	existing := []domain.ExistingSummary{{ID: e1}, {ID: e2}}
	raw := "```json\n" + `{"matches":[
		{"core_question_id":"` + a.String() + `","semantic_match_id":"` + e1.String() + `","semantic_score":0.93,"semantic_reason":" same concept "},
		{"core_question_id":"` + b.String() + `","semantic_match_id":"` + uuid.NewString() + `","semantic_score":0.95,"semantic_reason":"not offered"},
		{"core_question_id":"` + c.String() + `","semantic_match_id":"` + e2.String() + `","semantic_score":0.5,"semantic_reason":"too weak"},
		{"core_question_id":"` + uuid.NewString() + `","semantic_match_id":"` + e2.String() + `","semantic_score":0.9,"semantic_reason":"not asked"}
	]}` + "\n```"
	got, err := parseDuplicateJSON(raw, cands, existing)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 {
		t.Fatalf("got %d matches, want only the valid one: %+v", len(got), got)
	}
	m := got[a]
	if m.SemanticMatchID == nil || *m.SemanticMatchID != e1 || m.SemanticScore != 0.93 || m.SemanticReason != "same concept" {
		t.Fatalf("match = %+v", m)
	}
}

func TestParseDuplicateJSONAcceptsAnEmptyListAndRejectsGarbage(t *testing.T) {
	got, err := parseDuplicateJSON(`{"matches":[]}`, nil, nil)
	if err != nil || len(got) != 0 {
		t.Fatalf("empty list: %v %v", got, err)
	}
	if _, err := parseDuplicateJSON("not json", nil, nil); err == nil {
		t.Fatal("garbage was accepted")
	}
}
