package config

import (
	"os"
	"strings"
	"testing"
	"time"
)

func TestEmbeddingConfig(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	for _, key := range []string{"AI_EMBEDDING_MODEL", "AI_EMBEDDING_TIMEOUT", "AI_EMBEDDING_BATCH_SIZE", "AZURE_FOUNDRY_ENDPOINT", "AZURE_FOUNDRY_API_KEY"} {
		t.Setenv(key, "")
		if err := os.Unsetenv(key); err != nil {
			t.Fatal(err)
		}
	}

	cfg, err := Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.AI.EmbeddingEnabled() {
		t.Fatal("embedding is on without a model")
	}

	t.Setenv("AI_EMBEDDING_MODEL", "text-embedding-3-small")
	if _, err := Load(writeConfig(t, minimalYAML)); err == nil || !strings.Contains(err.Error(), "AZURE_FOUNDRY_ENDPOINT") {
		t.Fatalf("a model without the Foundry resource: err = %v", err)
	}

	t.Setenv("AZURE_FOUNDRY_ENDPOINT", "https://example.services.ai.azure.com/api/projects/p/openai/v1/responses")
	t.Setenv("AZURE_FOUNDRY_API_KEY", "key")
	t.Setenv("AI_EMBEDDING_TIMEOUT", "3s")
	t.Setenv("AI_EMBEDDING_BATCH_SIZE", "16")
	cfg, err = Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	e := cfg.AI.Embedding.Resolved()
	if !cfg.AI.EmbeddingEnabled() || e.Model != "text-embedding-3-small" || e.Timeout != 3*time.Second || e.BatchSize != 16 {
		t.Fatalf("from the environment = %+v, enabled %v", e, cfg.AI.EmbeddingEnabled())
	}

	t.Setenv("AI_EMBEDDING_BATCH_SIZE", "5000")
	if _, err := Load(writeConfig(t, minimalYAML)); err == nil {
		t.Fatal("a batch of 5000 was accepted")
	}
}

func TestEmbeddingConfigDefaults(t *testing.T) {
	e := EmbeddingConfig{Model: " m "}.Resolved()
	if e.Model != "m" || e.Timeout != 10*time.Second || e.BatchSize != 64 {
		t.Fatalf("%+v", e)
	}
}

func TestReverseAnswerTaskRoute(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	t.Setenv("GROQ_API_KEY", "groq-key")
	t.Setenv("AI_REVERSE_ANSWER_PROVIDER", "groq")
	t.Setenv("AI_REVERSE_ANSWER_TIMEOUT", "4s")
	cfg, err := Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	if r := cfg.AI.Route(TaskReverseAnswer); r.Provider != "groq" || r.Timeout != 4*time.Second {
		t.Fatalf("route = %+v", r)
	}
	if primary, fallback := cfg.TaskLLM(TaskReverseAnswer); primary.MaxRetries != 0 || len(fallback) != 0 {
		t.Fatalf("primary retries %d, fallback %+v: one attempt per entry by default", primary.MaxRetries, fallback)
	}
	if primary, _ := cfg.TaskLLM(TaskFollowUp); primary.MaxRetries != 1 {
		t.Fatalf("follow_up retries %d: other routes keep llm.max_retries", primary.MaxRetries)
	}
	found := false
	for _, task := range AITasks {
		found = found || task == TaskReverseAnswer
	}
	if !found {
		t.Fatal("reverse_answer is not an AI task")
	}
}

func TestKnowledgeMinSimilarity(t *testing.T) {
	if got := (EmbeddingConfig{}).Resolved().MinSimilarity; got != 0.30 {
		t.Fatalf("default = %v", got)
	}
	bad := AIConfig{AzureFoundryEndpoint: "https://x", AzureFoundryAPIKey: "k", Embedding: EmbeddingConfig{Model: "m", MinSimilarity: 1.5}}
	if err := bad.validateEmbedding(); err == nil {
		t.Fatal("1.5 accepted")
	}
}

func TestInterviewReverseQuestionLimit(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	t.Setenv("INTERVIEW_REVERSE_QUESTION_LIMIT", "")
	if err := os.Unsetenv("INTERVIEW_REVERSE_QUESTION_LIMIT"); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Interview.ReverseQuestionLimit != 2 {
		t.Fatalf("default = %d, want 2", cfg.Interview.ReverseQuestionLimit)
	}
	t.Setenv("INTERVIEW_REVERSE_QUESTION_LIMIT", "0")
	if cfg, err = Load(writeConfig(t, minimalYAML)); err != nil || cfg.Interview.ReverseQuestionLimit != 0 {
		t.Fatalf("0 turns the phase off: %v, %v", cfg.Interview.ReverseQuestionLimit, err)
	}
	t.Setenv("INTERVIEW_REVERSE_QUESTION_LIMIT", "6")
	if _, err := Load(writeConfig(t, minimalYAML)); err == nil {
		t.Fatal("6 accepted")
	}
}

func TestInterviewEarlyStopRun(t *testing.T) {
	t.Setenv("PAYOS_CLIENT_ID", "test-client-id")
	t.Setenv("PAYOS_API_KEY", "test-api-key")
	t.Setenv("PAYOS_CHECKSUM_KEY", "test-checksum-key")
	t.Setenv("INTERVIEW_EARLY_STOP_RUN", "")
	if err := os.Unsetenv("INTERVIEW_EARLY_STOP_RUN"); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(writeConfig(t, minimalYAML))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Interview.EarlyStopRun != 3 {
		t.Fatalf("default = %d, want 3", cfg.Interview.EarlyStopRun)
	}
	t.Setenv("INTERVIEW_EARLY_STOP_RUN", "5")
	if cfg, err = Load(writeConfig(t, minimalYAML)); err != nil || cfg.Interview.EarlyStopRun != 5 {
		t.Fatalf("5 from env: %v, %v", cfg.Interview.EarlyStopRun, err)
	}
	for _, bad := range []string{"-1", "21"} {
		t.Setenv("INTERVIEW_EARLY_STOP_RUN", bad)
		if _, err := Load(writeConfig(t, minimalYAML)); err == nil {
			t.Fatalf("%s accepted", bad)
		}
	}
}
