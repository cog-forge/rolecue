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

// Document is one synthetic Recruiter document of the set.
type Document struct {
	Title string
	File  string
}

var documents = []Document{
	{Title: "Backend team handbook", File: "handbook.md"},
	{Title: "Hiring FAQ", File: "hiring-faq.md"},
	{Title: "Team culture", File: "team-culture.md"},
}

// passages splits every document the way ingestion does.
func passages(t *testing.T) map[string][]domain.PassageDraft {
	t.Helper()
	out := map[string][]domain.PassageDraft{}
	for _, d := range documents {
		text, err := os.ReadFile("testdata/" + d.File)
		if err != nil {
			t.Fatal(err)
		}
		out[d.Title] = domain.Split(d.Title, string(text))
	}
	return out
}

// Recorded is testdata/embeddings.json: vectors of every passage's embed text and every question, from one model.
type Recorded struct {
	Model   string               `json:"model"`
	Vectors map[string][]float32 `json:"vectors"`
}

func loadRecorded(t *testing.T) Recorded {
	t.Helper()
	data, err := os.ReadFile("testdata/embeddings.json")
	if os.IsNotExist(err) {
		t.Skip("testdata/embeddings.json is missing: run TestRecordEmbeddings with -tags ai_live")
	}
	if err != nil {
		t.Fatal(err)
	}
	var r Recorded
	if err := json.Unmarshal(data, &r); err != nil {
		t.Fatal(err)
	}
	return r
}
