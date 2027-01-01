package ai

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/cloudwego/eino/schema"

	"github.com/cog-forge/rolecue/api/internal/config"
)

func scopeCheckerReplying(generate func([]*schema.Message) (*schema.Message, error)) *ScopeChecker {
	route := &Route{task: config.TaskEvaluation, budget: time.Second, entries: []routeEntry{{model: replyModel{generate: generate}}}}
	return &ScopeChecker{adapter: &TaskAdapter{route: route}, accepted: map[string]bool{}}
}

func TestScopeCheckerRefusesTheNamedItemsAndRemembersTheRest(t *testing.T) {
	calls := 0
	c := scopeCheckerReplying(func([]*schema.Message) (*schema.Message, error) {
		calls++
		return schema.AssistantMessage("```json\n{\"out_of_scope\":[2]}\n```", nil), nil
	})
	if got := c.OutOfScope(context.Background(), []string{"What is a B-tree?", "How do you cook pho?"}); !slices.Equal(got, []int{1}) {
		t.Fatalf("out of scope = %v, want [1]", got)
	}
	if got := c.OutOfScope(context.Background(), []string{"What is a B-tree?"}); got != nil || calls != 1 {
		t.Fatalf("out of scope = %v after %d calls, want the accepted text remembered", got, calls)
	}
}

// Decided with the owner: when the AI cannot answer, saving goes on.
func TestScopeCheckerRefusesNothingWhenTheAIFails(t *testing.T) {
	for name, generate := range map[string]func([]*schema.Message) (*schema.Message, error){
		"error": func([]*schema.Message) (*schema.Message, error) { return nil, errors.New("down") },
		"junk":  func([]*schema.Message) (*schema.Message, error) { return schema.AssistantMessage("sorry", nil), nil },
		"unknown item": func([]*schema.Message) (*schema.Message, error) {
			return schema.AssistantMessage(`{"out_of_scope":[9]}`, nil), nil
		},
	} {
		t.Run(name, func(t *testing.T) {
			if got := scopeCheckerReplying(generate).OutOfScope(context.Background(), []string{"x"}); got != nil {
				t.Fatalf("out of scope = %v, want nothing", got)
			}
		})
	}
}
