//go:build ai_live

package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/cloudwego/eino/schema"
	"github.com/cog-forge/rolecue/api/internal/config"
	ed "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	id "github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	qd "github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	rd "github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
	"go.uber.org/zap"
	"go.uber.org/zap/zapcore"
	"go.uber.org/zap/zaptest/observer"
)

func TestLiveTasks(t *testing.T) {
	cfg, err := config.Load("")
	if err != nil {
		t.Fatal("config invalid")
	}
	for _, provider := range []string{"groq", "gemini", "cloudflare", "openrouter", "bedrock", config.ProviderAzureFoundry} {
		t.Run(provider, func(t *testing.T) {
			if reason := liveSkipReason(cfg, provider); reason != "" {
				t.Skip(reason)
			}
			for _, task := range config.AITasks {
				if provider == config.ProviderAzureFoundry && task == config.TaskFollowUp {
					continue // The Azure rollout keeps the live follow-up route on Groq.
				}
				t.Run(string(task), func(t *testing.T) {
					cfg := *cfg
					zero := 0
					timeout := 30 * time.Second
					if task == config.TaskBank {
						timeout = 90 * time.Second
					}
					route := config.TaskRoute{Provider: provider, Model: liveModel(provider), Timeout: timeout, MaxRetries: &zero}
					// A bake-off measures one provider: AI_LIVE_NO_FALLBACK drops Groq's Gemini fallback.
					if provider == "groq" && os.Getenv("AI_LIVE_NO_FALLBACK") == "" {
						route.Fallback = "gemini"
					}
					if provider == config.ProviderAzureFoundry {
						route.Model = "gpt-5.4-mini"
						if configured := cfg.AI.Route(task).Timeout; configured > 0 {
							route.Timeout = configured
						}
						if task == config.TaskEvaluation {
							route.Model = "gpt-5.4"
						}
						if os.Getenv("AI_LIVE_NO_FALLBACK") == "" {
							route.Fallback = "groq,cloudflare,gemini"
						}
					}
					// A 429 seen by one sample must not put the provider on cooldown for the next one.
					sharedHealth = NewProviderHealth(time.Now)
					// AI_LIVE_PACE (for example 65s) spaces the samples so a per-minute token limit, such as Groq's
					// free 8K TPM, does not turn a bake-off into a rate-limit test.
					pace, _ := time.ParseDuration(os.Getenv("AI_LIVE_PACE"))
					if pace > 0 {
						time.Sleep(pace)
					}
					cfg.AI.JD = route
					cfg.AI.Bank = route
					cfg.AI.FollowUp = route
					cfg.AI.Evaluation = route
					core, logs := observer.New(zapcore.DebugLevel)
					ctx := logger.ToContext(context.Background(), &logger.Logger{Logger: zap.New(core)})
					adapter, err := NewTaskAdapter(ctx, &cfg, task)
					if err != nil {
						t.Fatal("cannot build adapter")
					}
					start := time.Now()
					switch task {
					case config.TaskJD:
						_, err = adapter.Extract(ctx, `We are hiring a Senior Backend Engineer. Required technical skills are Go, PostgreSQL, API design and automated testing. Docker is preferred. Build reliable payment services.`)
					case config.TaskBank:
						in := qd.GenerationInput{Seniority: qd.SeniorityLevel{Name: "Senior"}, Requirements: []qd.ConfirmedRequirement{{Name: "Go", Target: "Unspecified", Type: "required"}, {Name: "PostgreSQL", Target: "Unspecified", Type: "required"}, {Name: "API design", Target: "Unspecified", Type: "required"}, {Name: "Automated testing", Target: "Unspecified", Type: "required"}}}
						if provider == config.ProviderAzureFoundry {
							in.Topics = liveRoadmapTopics(t, ctx, &cfg, in)
							in.Grading = true
						}
						_, err = adapter.Generate(ctx, in, 50)
					case config.TaskFollowUp:
						_, err = adapter.Decide(ctx, id.FollowUpContext{CoreQuestion: "How would you prevent lost updates?", Exchanges: []id.Exchange{{Question: "How would you prevent lost updates?", Answer: "I would use the database."}}})
					case config.TaskEvaluation:
						if provider == config.ProviderAzureFoundry || (provider == "groq" && os.Getenv("AI_LIVE_AZURE_FOUNDRY") == "1") {
							liveRubricCalibration(t, ctx, adapter, pace)
							break
						}
						_, err = adapter.GradeQuestion(ctx, ed.QuestionGradeInput{
							QuestionPosition: 1, RubricName: "Explain a mechanism", ExpectedAnswer: "Transactions group writes so they commit or roll back together.",
							Criteria: []ed.GradeCriterion{{ID: uuid.New(), Key: "C1", MetricID: uuid.New(), MetricName: "Technical accuracy", Name: "Explains the mechanism", MaxPoints: 2, ScoringGuide: "0 = wrong; 1 = partly correct; 2 = correct and complete."}},
							Turns:    []ed.GradeTurn{{Position: 1, Kind: "core", Question: "How do transactions help?", Answer: "They group writes atomically, so either all of them commit or none do."}},
						})
					}
					tokens, attempts, fallbacks := 0, 0, 0
					for _, e := range logs.All() {
						f := e.ContextMap()
						if e.Message == "question bank batch rejected" {
							t.Logf("bank batch rejected: accepted=%v requested=%v proposed=%v rule=%v", f["accepted"], f["requested"], f["proposed"], f["cause_chain"])
						}
						if e.Message == "llm.task_attempt completed" || f["op"] == "llm.task_attempt" {
							if f["event"] == "start" {
								continue
							}
						}
						if f["total_tokens"] != nil {
							tokens += int(f["total_tokens"].(int64))
						}
						if f["op"] == "llm.task_attempt" {
							if _, ok := f["duration"]; ok {
								attempts++
								if provider == config.ProviderAzureFoundry && task == config.TaskBank {
									t.Logf("bank route attempt: provider=%v reason=%v duration=%v", f["provider"], f["reason"], f["duration"])
								}
								if f["provider"] != provider {
									fallbacks++
								}
							}
						}
					}
					t.Logf("provider=%s task=%s budget=%s elapsed=%s tokens=%d attempts=%d fallback=%d reason=%s", provider, task, route.Timeout, time.Since(start).Round(time.Millisecond), tokens, attempts, fallbacks, llmFailureReason(err))
					if err != nil {
						t.Errorf("task failed (%s)", llmFailureReason(err))
					}
				})
			}
		})
	}
}

func liveRoadmapTopics(t *testing.T, ctx context.Context, cfg *config.Config, bank qd.GenerationInput) []qd.RoadmapTopic {
	t.Helper()
	adapter, err := NewTopicsAdapter(ctx, cfg)
	if err != nil {
		t.Fatal("cannot build roadmap adapter")
	}
	in := rd.TopicInput{SeniorityName: bank.Seniority.Name}
	for _, req := range bank.Requirements {
		in.Requirements = append(in.Requirements, rd.TopicRequirement{Name: req.Name, Target: req.Target, Type: req.Type})
	}
	start := time.Now()
	proposal, err := adapter.GenerateTopics(ctx, in)
	if err != nil {
		t.Fatalf("roadmap generation failed (%s)", llmFailureReason(err))
	}
	topics := make([]qd.RoadmapTopic, 0, len(proposal.Topics))
	for _, topic := range proposal.Topics {
		topics = append(topics, qd.RoadmapTopic{ID: uuid.New(), Title: topic.Title, Description: topic.Description})
	}
	t.Logf("roadmap passed validation with %d topics in %s", len(topics), time.Since(start).Round(time.Millisecond))
	return qd.BalancedQuotas(topics, 50)
}

func liveRubricCalibration(t *testing.T, ctx context.Context, adapter *TaskAdapter, pace time.Duration) {
	t.Helper()
	// Synthetic answers paired with reference scores from the stated rubric.
	answers := []struct {
		text  string
		score int32
	}{
		{"All writes in a transaction commit together or roll back together.", 2},
		{"A transaction groups writes.", 1},
		{"It makes the database screen brighter.", 0},
		{"If a write fails, all writes in the transaction are rolled back, so partial writes cannot persist.", 2},
		{"It groups database operations as one unit.", 1},
		{"It renders the presentation.", 0},
		{"Either every write is saved as a unit, or none of the writes are saved.", 2},
		{"It groups related writes in the database.", 1},
	}
	criterion := ed.GradeCriterion{ID: uuid.New(), Key: "C1", MetricID: uuid.New(), MetricName: "Technical accuracy", Name: "Explains transaction atomicity", MaxPoints: 2, ScoringGuide: "0 = no relevant claim; 1 = says writes are grouped without an all-or-nothing guarantee; 2 = explains that all writes commit together or none persist."}
	for i, answer := range answers {
		if i > 0 && pace > 0 {
			time.Sleep(pace)
		}
		position := int32(i + 1)
		start := time.Now()
		grade, err := adapter.GradeQuestion(ctx, ed.QuestionGradeInput{
			QuestionPosition: position, RubricName: "Transaction atomicity", ExpectedAnswer: "The transaction commits all writes or rolls them all back.",
			Criteria: []ed.GradeCriterion{criterion},
			Turns:    []ed.GradeTurn{{Position: position, Kind: "core", Question: "How does a transaction help when writing several rows?", Answer: answer.text}},
		})
		if err != nil {
			t.Errorf("question %d grading failed (%s)", position, llmFailureReason(err))
			continue
		}
		got := grade.Criteria[0]
		t.Logf("question=%d points=%d expected=%d evidence=%t elapsed=%s", position, got.Points, answer.score, got.EvidencePosition != nil, time.Since(start).Round(time.Millisecond))
		if got.Points != answer.score {
			t.Errorf("question %d points = %d, want %d", position, got.Points, answer.score)
		}
	}
}

// liveModel is the model a live run names for a provider; "" lets the provider's default apply.
func liveModel(provider string) string {
	if provider == "openrouter" {
		return "openrouter/free"
	}
	return ""
}

// liveSkipReason says why a provider cannot be tried live, or "" when it can. Bedrock is opt-in
// (AI_LIVE_BEDROCK=1) because its account restriction makes every call fail until AWS lifts it.
func liveSkipReason(cfg *config.Config, provider string) string {
	switch provider {
	case "groq":
		if cfg.AI.GroqAPIKey == "" {
			return "GROQ_API_KEY is not set"
		}
	case "gemini":
		if cfg.LLM.APIKey == "" {
			return "LLM_API_KEY is not set"
		}
	case "cloudflare":
		if !cfg.AI.HasCloudflareCredentials() {
			return "CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_AI_API_TOKEN is not set"
		}
	case "openrouter":
		if cfg.AI.OpenRouterAPIKey == "" {
			return "OPENROUTER_API_KEY is not set"
		}
	case "bedrock":
		if os.Getenv("AI_LIVE_BEDROCK") != "1" {
			return "set AI_LIVE_BEDROCK=1 to try Bedrock live (pending the AWS account approval)"
		}
		if cfg.AI.BedrockAPIKey == "" {
			return "AWS_BEARER_TOKEN_BEDROCK is not set"
		}
	case config.ProviderAzureFoundry:
		if os.Getenv("AI_LIVE_AZURE_FOUNDRY") != "1" {
			return "set AI_LIVE_AZURE_FOUNDRY=1 to try Azure Foundry live"
		}
		if cfg.AI.AzureFoundryEndpoint == "" || cfg.AI.AzureFoundryAPIKey == "" {
			return "AZURE_FOUNDRY_ENDPOINT or AZURE_FOUNDRY_API_KEY is not set"
		}
	}
	return ""
}

func TestLiveModelIDsAndJSON(t *testing.T) {
	cfg, err := config.Load("")
	if err != nil {
		t.Fatal("invalid config")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.groq.com/openai/v1/models", nil)
	if err != nil {
		t.Fatal("request construction failed")
	}
	req.Header.Set("Authorization", "Bearer "+cfg.AI.GroqAPIKey)
	req.Header.Set("User-Agent", "rolecue/1.0")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal("model list unavailable")
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != 200 {
		t.Fatalf("model list HTTP %d", resp.StatusCode)
	}
	var models struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if json.NewDecoder(resp.Body).Decode(&models) != nil {
		t.Fatal("invalid model list")
	}
	for _, id := range []string{"openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"} {
		found := false
		for _, m := range models.Data {
			if m.ID == id {
				found = true
			}
		}
		if !found {
			t.Fatalf("model missing: %s", id)
		}
		m, err := NewChatModel(ctx, config.LLMConfig{Provider: "groq", APIKey: cfg.AI.GroqAPIKey, Model: id, Timeout: 10 * time.Second})
		if err != nil {
			t.Fatal("model construction failed")
		}
		msg, err := m.Generate(ctx, []*schema.Message{schema.UserMessage(`Return a JSON object with a boolean field ok set to true.`)})
		if err != nil {
			t.Fatalf("%s JSON request failed: %s", id, llmFailureReason(err))
		}
		var value struct {
			OK bool `json:"ok"`
		}
		if json.Unmarshal([]byte(msg.Content), &value) != nil || !value.OK {
			t.Fatalf("%s JSON mode failed", id)
		}
		t.Logf("%s available; JSON mode accepted", id)
	}
}
