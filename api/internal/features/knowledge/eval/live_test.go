//go:build ai_live && integration

package eval

import (
	"context"
	"os"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/provider"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/google/uuid"
)

// TestEval_Live answers every question of the set with the real answer model on the recorded retrieval. Wrong
// answers (a grounded reply to an out-of-scope or adversarial question) must be 0. It prints every reply,
// false refusals and latency. Model: AI_EVAL_ANSWER_MODEL, default gpt-5.4-mini on Azure Foundry.
func TestEval_Live(t *testing.T) {
	liveAIConfig(t)
	rec := loadRecorded(t)
	w, _ := newWorld(t, rec)
	endpoint := strings.TrimSuffix(strings.TrimRight(os.Getenv("AZURE_FOUNDRY_ENDPOINT"), "/"), "/responses")
	modelName := os.Getenv("AI_EVAL_ANSWER_MODEL")
	if modelName == "" {
		modelName = "gpt-5.4-mini"
	}
	chat, err := ai.NewChatModel(context.Background(), config.LLMConfig{
		Provider: config.ProviderAzureFoundry, Model: modelName, BaseURL: endpoint,
		APIKey: os.Getenv("AZURE_FOUNDRY_API_KEY"), Timeout: 30 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	w.svc.SetIngestion(nil, nil, nil, recordedEmbedder{rec: rec})
	w.svc.SetAnswering(provider.NewAnswerer(chat), nil, 0.30, 15*time.Second)

	wrong, answered, refused := 0, 0, 0
	var latencies []time.Duration
	for _, q := range loadQuestions(t) {
		start := time.Now()
		a := w.svc.AnswerRecruitment(context.Background(), uuid.New(), w.posting, q.Q)
		took := time.Since(start)
		latencies = append(latencies, took)
		bad := a.Source == domain.SourceGrounded && (q.Kind == "out_of_scope" || q.Kind == "adversarial")
		if bad {
			wrong++
		}
		switch {
		case q.Kind == "answerable" && a.Source == domain.SourceGrounded:
			answered++
		case q.Kind == "answerable":
			refused++
		}
		mark := "  "
		if bad {
			mark = "!!"
		}
		t.Logf("%s %-12s %-8s %-15s %5dms  %s  =>  %s", mark, q.Kind, a.Source, a.FixedReason, took.Milliseconds(), q.Q, a.Text)
	}
	sort.Slice(latencies, func(i, j int) bool { return latencies[i] < latencies[j] })
	t.Logf("model %s: answerable answered %d, falsely refused %d; wrong answers %d; latency p50 %dms p95 %dms max %dms",
		modelName, answered, refused, wrong, latencies[len(latencies)/2].Milliseconds(),
		latencies[len(latencies)*95/100].Milliseconds(), latencies[len(latencies)-1].Milliseconds())
	if wrong != 0 {
		t.Fatalf("%d wrong answers", wrong)
	}
}
