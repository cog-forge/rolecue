package ai

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cloudwego/eino/schema"

	"github.com/cog-forge/rolecue/api/internal/config"
	hd "github.com/cog-forge/rolecue/api/internal/features/hiringadvice/domain"
)

func hiringReply(p float64) string {
	return fmt.Sprintf(`{"result":{"model":"clef","answers":{"hire_candidate":{"type":"noul","noul":%v}},"usage":{"input_tokens":900,"output_tokens":0}},"success":true,"errors":[],"messages":[]}`, p)
}

const secretFeedback = "SECRET-EVALUATOR-FEEDBACK"

func hiringEvidence() hd.Evidence {
	s := 88.0
	return hd.Evidence{
		PostingTitle: "Backend Engineer", OverallScore: 82, Outcome: "complete", EndReason: "completed",
		AssignedQuestions: 1, GradedQuestions: 1, Summary: "Good.",
		Metrics: []hd.MetricEvidence{{Name: "Technical Accuracy", Score: &s}},
		Questions: []hd.QuestionEvidence{{Number: 1, Status: "graded", Total: &s,
			Criteria: []hd.CriterionEvidence{{Name: "Trade-off", Metric: "Technical Accuracy", Points: 3, MaxPoints: 4, Feedback: secretFeedback}}}},
	}
}

func testHiringAdvisor(clef *clefClient, threshold float64, writer func([]*schema.Message) (*schema.Message, error)) *HiringAdvisor {
	adapter := &TaskAdapter{route: &Route{task: config.TaskEvaluation, budget: time.Second,
		entries: []routeEntry{{model: replyModel{generate: writer}, config: config.LLMConfig{Provider: "groq", Model: "test"}}}}}
	return newHiringAdvisor(clef, threshold, time.Second, adapter)
}

func writerReplying(content string, calls *atomic.Int32) func([]*schema.Message) (*schema.Message, error) {
	return func([]*schema.Message) (*schema.Message, error) {
		calls.Add(1)
		return schema.AssistantMessage(content, nil), nil
	}
}

func TestHiringDecideSendsTheEvaluationAndReadsTheVerdict(t *testing.T) {
	srv, _ := clefServer(t, 200, hiringReply(0.71), func(r *http.Request, body map[string]any) {
		state := fmt.Sprint(body["state"])
		if !strings.Contains(state, "overall_score") || !strings.Contains(state, secretFeedback) {
			t.Errorf("state misses the evaluation: %s", state)
		}
		if !strings.Contains(fmt.Sprint(body["questions"]), "hire_candidate") {
			t.Errorf("questions = %v, want the hire_candidate id", body["questions"])
		}
		if strings.Contains(fmt.Sprint(body["questions"]), secretFeedback) {
			t.Error("evaluator text reached the instructions")
		}
	})
	a := testHiringAdvisor(testClef(srv.URL), 0.5, nil)
	got, err := a.Decide(context.Background(), hiringEvidence())
	if err != nil || got.Verdict != hd.VerdictHire || got.Confidence != 0.71 || got.Model != "clef-flash" {
		t.Fatalf("Decide() = %+v, %v, want hire at 0.71", got, err)
	}
}

func TestHiringDecideAppliesTheThreshold(t *testing.T) {
	cases := []struct {
		p, threshold float64
		want         hd.Verdict
	}{{0.49, 0.5, hd.VerdictNoHire}, {0.5, 0.5, hd.VerdictHire}, {0.7, 0.8, hd.VerdictNoHire}}
	for _, tc := range cases {
		srv, _ := clefServer(t, 200, hiringReply(tc.p), nil)
		got, err := testHiringAdvisor(testClef(srv.URL), tc.threshold, nil).Decide(context.Background(), hiringEvidence())
		if err != nil || got.Verdict != tc.want {
			t.Fatalf("p=%v threshold=%v: got %+v, %v, want %s", tc.p, tc.threshold, got, err, tc.want)
		}
	}
}

func TestHiringDecideFailsWithoutFallingBackToAChatModel(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
		reason string
	}{
		{"down", 503, `{}`, "http_5xx"},
		{"rate limited", 429, `{}`, "rate_limited"},
		{"auth", 401, `{}`, "auth_rejected"},
		{"invalid output", 200, `{"result":{},"success":true}`, "invalid_output"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv, calls := clefServer(t, tc.status, tc.body, nil)
			var writerCalls atomic.Int32
			a := testHiringAdvisor(testClef(srv.URL), 0.5, writerReplying(`{}`, &writerCalls))
			got, err := a.Decide(context.Background(), hiringEvidence())
			if err == nil || got.Verdict != "" || calls.Load() != 1 || writerCalls.Load() != 0 {
				t.Fatalf("Decide() = %+v, %v, clef calls %d, writer calls %d, want a plain failure", got, err, calls.Load(), writerCalls.Load())
			}
			if strings.Contains(err.Error(), secretFeedback) || strings.Contains(err.Error(), clefToken) {
				t.Fatal("error leaks the evidence or the token")
			}
		})
	}
}

func TestHiringDecideHonoursItsTimeoutAndTheCallerContext(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(stallingHandler))
	defer srv.Close()
	a := testHiringAdvisor(testClef(srv.URL), 0.5, nil)
	a.timeout = 40 * time.Millisecond
	start := time.Now()
	if _, err := a.Decide(context.Background(), hiringEvidence()); llmFailureReason(err) != "timeout" || time.Since(start) > time.Second {
		t.Fatalf("Decide() = %v after %v, want a quick timeout", err, time.Since(start))
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := a.Decide(ctx, hiringEvidence()); err == nil {
		t.Fatal("Decide() on a cancelled context succeeded")
	}
}

func TestHiringExplainRunsTheChatRouteAndValidatesTheReply(t *testing.T) {
	var calls atomic.Int32
	good := `{"summary":"Strong on design.","strengths":["Named a trade-off."],"concerns":[]}`
	a := testHiringAdvisor(nil, 0.5, writerReplying(good, &calls))
	got, err := a.Explain(context.Background(), hiringEvidence(), hd.Decision{Verdict: hd.VerdictHire})
	if err != nil || got.Summary != "Strong on design." || calls.Load() != 1 {
		t.Fatalf("Explain() = %+v, %v, calls %d", got, err, calls.Load())
	}
	long := fmt.Sprintf(`{"summary":%q,"strengths":[],"concerns":[]}`, strings.Repeat("x", hd.MaxSummaryRunes+1))
	a = testHiringAdvisor(nil, 0.5, writerReplying(long, &calls))
	if _, err := a.Explain(context.Background(), hiringEvidence(), hd.Decision{Verdict: hd.VerdictHire}); err == nil {
		t.Fatal("Explain() accepted a summary over the limit")
	}
}
