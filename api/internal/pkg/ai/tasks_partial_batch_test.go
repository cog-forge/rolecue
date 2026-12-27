package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/cloudwego/eino/schema"
	"go.uber.org/zap"
	"go.uber.org/zap/zaptest/observer"

	"github.com/cog-forge/rolecue/api/internal/config"
	qd "github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
)

// faultyBank answers every batch from its quotas, then lets fault damage the reply. first keeps the question
// texts of two models apart.
func faultyBank(t *testing.T, first int, calls *int, fault func(call int, items []map[string]any) []map[string]any) replyModel {
	t.Helper()
	return replyModel{generate: func(msgs []*schema.Message) (*schema.Message, error) {
		*calls++
		var data struct {
			Topics []struct {
				ID        string `json:"id"`
				Questions int    `json:"questions"`
			} `json:"untrusted_roadmap_topics"`
		}
		if err := json.Unmarshal([]byte(msgs[1].Content), &data); err != nil {
			t.Fatal(err)
		}
		var items []map[string]any
		for _, topic := range data.Topics {
			for i := 0; i < topic.Questions; i++ {
				n := first + *calls*100 + len(items)
				items = append(items, map[string]any{"question": fmt.Sprintf("Question %d on %s?", n, fixtureTerm(n)),
					"topic_id": topic.ID, "difficulty": "easy", "rubric_id": nil, "expected_answer": "Key points."})
			}
		}
		body, _ := json.Marshal(map[string]any{"questions": fault(*calls, items)})
		return schema.AssistantMessage(string(body), nil), nil
	}}
}

func twoProviderBank(first, second replyModel) *TaskAdapter {
	return &TaskAdapter{route: &Route{task: config.TaskBank, budget: 20 * time.Second, entries: []routeEntry{
		{model: first, config: config.LLMConfig{Provider: config.ProviderAzureFoundry}},
		{model: second, config: config.LLMConfig{Provider: "gemini"}}}}}
}

// The faults gpt-5.4-mini made in every batch of one real bank: one question short, or one id copied wrongly.
func TestABatchWithOneBadQuestionIsKeptAndRefilled(t *testing.T) {
	clean := func(_ int, items []map[string]any) []map[string]any { return items }
	for name, fault := range map[string]func(int, []map[string]any) []map[string]any{
		"one question short": func(call int, items []map[string]any) []map[string]any {
			if call <= 5 {
				return items[:len(items)-1]
			}
			return items
		},
		"question given to another topic": func(call int, items []map[string]any) []map[string]any {
			if call <= 5 {
				items[len(items)-1]["topic_id"] = items[0]["topic_id"]
			}
			return items
		},
		"unknown rubric id": func(call int, items []map[string]any) []map[string]any {
			if call <= 5 {
				items[4]["rubric_id"] = "R99"
			}
			return items
		},
		"unknown topic id": func(call int, items []map[string]any) []map[string]any {
			if call <= 5 {
				items[4]["topic_id"] = "T99"
			}
			return items
		},
		"empty expected answer": func(call int, items []map[string]any) []map[string]any {
			if call <= 5 {
				items[4]["expected_answer"] = " "
			}
			return items
		},
		"repeated question": func(call int, items []map[string]any) []map[string]any {
			if call <= 5 {
				items[4]["question"] = items[3]["question"]
			}
			return items
		},
	} {
		t.Run(name, func(t *testing.T) {
			core, logs := observer.New(zap.InfoLevel)
			ctx := logger.ToContext(context.Background(), &logger.Logger{Logger: zap.New(core)})
			topics := qd.BalancedQuotas(rankedTopics(10), 50) // two whole topics per batch
			var primary, fallback int
			adapter := twoProviderBank(faultyBank(t, 0, &primary, fault), faultyBank(t, 5000, &fallback, clean))
			bank, err := adapter.Generate(ctx, qd.GenerationInput{Grading: true, Topics: topics}, 50)
			if err != nil || len(bank.Questions) != 50 {
				t.Fatalf("questions=%d err=%v", len(bank.Questions), err)
			}
			counts := qd.CountByTopic(bank.Questions)
			for _, topic := range topics {
				if counts[topic.ID] != topic.Quota {
					t.Errorf("%s has %d questions, want %d", topic.Title, counts[topic.ID], topic.Quota)
				}
			}
			// Five batches lose one question each and one more batch writes the five that are missing.
			if primary != 6 || fallback != 0 {
				t.Fatalf("primary calls=%d fallback calls=%d, want 6 and 0", primary, fallback)
			}
			if n := logs.FilterMessage("question bank batch kept in part").Len(); n != 5 {
				t.Fatalf("partial batches logged %d times, want 5", n)
			}
		})
	}
}

func TestABatchThatIsMostlyUnusableFallsBack(t *testing.T) {
	core, logs := observer.New(zap.WarnLevel)
	ctx := logger.ToContext(context.Background(), &logger.Logger{Logger: zap.New(core)})
	topics := qd.BalancedQuotas(rankedTopics(2), 10)
	var primary, fallback int
	adapter := twoProviderBank(
		faultyBank(t, 0, &primary, func(_ int, items []map[string]any) []map[string]any { return items[:4] }),
		faultyBank(t, 5000, &fallback, func(_ int, items []map[string]any) []map[string]any { return items }))
	bank, err := adapter.Generate(ctx, qd.GenerationInput{Grading: true, Topics: topics}, 10)
	if err != nil || len(bank.Questions) != 10 || primary != 1 || fallback != 1 {
		t.Fatalf("questions=%d primary=%d fallback=%d err=%v", len(bank.Questions), primary, fallback, err)
	}
	rejected := logs.FilterMessage("question bank batch rejected").All()
	if len(rejected) != 1 || rejected[0].ContextMap()["proposed"] != int64(4) {
		t.Fatalf("rejection must report the 4 proposed questions: %+v", rejected)
	}
}
