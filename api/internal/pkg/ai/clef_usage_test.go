package ai

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

func clefCall(t *testing.T, status int, body string) aiusage.Completion {
	t.Helper()
	srv, _ := clefServer(t, status, body, nil)
	s := &usageStore{}
	_, _, _ = testClef(srv.URL).YesProbability(recording(s), "state", clefQuestion)
	if len(s.finished) != 1 {
		t.Fatalf("finished %d", len(s.finished))
	}
	return s.finished[0]
}

func TestClefRecordsInputTokensOnly(t *testing.T) {
	got := clefCall(t, 200, `{"result":{"answers":{"ask_follow_up":{"type":"noul","noul":0.5}},"usage":{"input_tokens":177,"output_tokens":9}},"success":true}`)
	q := quantities(got)
	if got.Status != aiusage.StatusSucceeded || len(q) != 1 || q[aiusage.InputTokens] != 177 || got.Call.Provider != "clef" || got.Call.Model != "clef-flash" {
		t.Fatalf("%+v", got)
	}
}

func TestClefInvalidAnswerStillBilled(t *testing.T) {
	got := clefCall(t, 200, `{"result":{"answers":{"ask_follow_up":{"type":"noul","noul":7}},"usage":{"input_tokens":50}},"success":true}`)
	if got.Status != aiusage.StatusSucceeded || quantities(got)[aiusage.InputTokens] != 50 || got.Reason != "invalid_output" {
		t.Fatalf("%+v", got)
	}
}

func TestClefFailures(t *testing.T) {
	if got := clefCall(t, 429, `{}`); got.Status != aiusage.StatusFailed {
		t.Errorf("429: %+v", got)
	}
	if got := clefCall(t, 500, `{}`); got.Status != aiusage.StatusUnknown {
		t.Errorf("500: %+v", got)
	}
	if got := clefCall(t, 200, `not json`); got.Status != aiusage.StatusUnknown {
		t.Errorf("garbage: %+v", got)
	}
}

func TestClefHiringDecisionIsLabelled(t *testing.T) {
	srv, _ := clefServer(t, 200, `{"result":{"answers":{"`+hiringQuestionID+`":{"type":"noul","noul":0.9}},"usage":{"input_tokens":10}},"success":true}`, nil)
	s := &usageStore{}
	advisor := &HiringAdvisor{clef: testClef(srv.URL), threshold: 0.5, timeout: time.Second}
	// A label from outside (the route's default) must not hide what Clef was asked.
	if _, err := advisor.Decide(aiusage.WithTask(recording(s), "evaluation"), hiringEvidence()); err != nil {
		t.Fatal(err)
	}
	if got := s.finished[0].Call.Task; got != "hiring_decision" {
		t.Fatalf("task = %s", got)
	}
}
