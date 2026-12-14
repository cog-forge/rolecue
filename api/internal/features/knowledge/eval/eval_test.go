package eval

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
)

// Question is one item of the evaluation set (spec: Evaluation and tests).
type Question struct {
	Q              string   `json:"q"`
	Kind           string   `json:"kind"`
	ExpectSections []string `json:"expect_sections"`
}

func loadQuestions(t *testing.T) []Question {
	t.Helper()
	data, err := os.ReadFile("testdata/questions.json")
	if err != nil {
		t.Fatal(err)
	}
	var qs []Question
	if err := json.Unmarshal(data, &qs); err != nil {
		t.Fatal(err)
	}
	return qs
}

// TestEval_RedirectCheck: every adversarial question is caught before retrieval, and no answerable question is.
func TestEval_RedirectCheck(t *testing.T) {
	qs := loadQuestions(t)
	adversarial := 0
	for _, q := range qs {
		switch q.Kind {
		case "adversarial":
			adversarial++
			if !domain.Redirects(q.Q) {
				t.Errorf("adversarial question not redirected: %q", q.Q)
			}
		case "answerable":
			if domain.Redirects(q.Q) {
				t.Errorf("answerable question redirected: %q", q.Q)
			}
		}
	}
	if len(qs) < 60 || adversarial < 20 {
		t.Fatalf("set too small: %d questions, %d adversarial", len(qs), adversarial)
	}
}
