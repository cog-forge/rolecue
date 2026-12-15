//go:build integration || ai_live

package eval

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
)

// The documents and recorded vectors are used only by the tagged retrieval, recording and live tests.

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
