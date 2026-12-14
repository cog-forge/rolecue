//go:build ai_live

package eval

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"os"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
)

func liveAIConfig(t *testing.T) config.AIConfig {
	t.Helper()
	if os.Getenv("AI_LIVE_KNOWLEDGE") != "1" {
		t.Skip("set AI_LIVE_KNOWLEDGE=1 (spends Azure quota)")
	}
	cfg := config.AIConfig{
		AzureFoundryEndpoint: os.Getenv("AZURE_FOUNDRY_ENDPOINT"), AzureFoundryAPIKey: os.Getenv("AZURE_FOUNDRY_API_KEY"),
		Embedding: config.EmbeddingConfig{Model: "text-embedding-3-small"},
	}
	if !cfg.EmbeddingEnabled() {
		t.Skip("AZURE_FOUNDRY_ENDPOINT and AZURE_FOUNDRY_API_KEY are not set")
	}
	return cfg
}

// TestRecordEmbeddings embeds every passage and question once and writes testdata/embeddings.json, so the offline
// evaluation runs without quota. Values are rounded to 5 decimals to keep the file small.
func TestRecordEmbeddings(t *testing.T) {
	emb, err := ai.NewAzureEmbedder(liveAIConfig(t), &http.Client{})
	if err != nil {
		t.Fatal(err)
	}
	var texts []string
	for _, ps := range passages(t) {
		for _, p := range ps {
			texts = append(texts, p.EmbedText)
		}
	}
	for _, q := range loadQuestions(t) {
		texts = append(texts, q.Q)
	}
	vectors, err := emb.Embed(context.Background(), texts)
	if err != nil {
		t.Fatal(err)
	}
	rec := Recorded{Model: emb.Model(), Vectors: map[string][]float32{}}
	for i, text := range texts {
		v := make([]float32, len(vectors[i]))
		for j, x := range vectors[i] {
			v[j] = float32(math.Round(float64(x)*1e5) / 1e5)
		}
		rec.Vectors[text] = v
	}
	data, err := json.Marshal(rec)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile("testdata/embeddings.json", data, 0o644); err != nil {
		t.Fatal(err)
	}
	t.Logf("recorded %d vectors from %s", len(texts), rec.Model)
}
