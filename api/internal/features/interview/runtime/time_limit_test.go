package runtime

import (
	"bytes"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/gorilla/websocket"
)

// The interview time limit over the real service: the socket learns the deadline, an answer given after it
// is stored, and the session then ends with timed_out instead of a follow-up or the next question.

func timedRepository(deadline time.Time, questions ...string) *memoryRepository {
	repo := newMemoryRepository(questions...)
	limit := int32(1)
	repo.kind, repo.limit, repo.deadline = domain.TypeRecruitment, &limit, &deadline
	return repo
}

func TestAnswerAfterTheDeadlineIsStoredThenTheSessionTimesOut(t *testing.T) {
	deadline := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	repo := timedRepository(deadline, "Q1", "Q2", "Q3")
	decider := &followUpDecider{}
	h := followUpHarness(t, repo, decider, 3)
	c, sync, turn := h.connect()
	if sync.TimeLimitSeconds == nil || *sync.TimeLimitSeconds != 60 || sync.Deadline == nil || *sync.Deadline != deadline.Format(time.RFC3339) {
		t.Fatalf("sync limit=%v deadline=%v", sync.TimeLimitSeconds, sync.Deadline)
	}
	if turn.Deadline == nil || *turn.Deadline != deadline.Format(time.RFC3339) {
		t.Fatalf("turn deadline = %v", turn.Deadline)
	}
	c.listen("played-1", turn.Position)

	// The time runs out while the Candidate answers: the answer is still taken.
	repo.mu.Lock()
	past := time.Now().Add(-time.Second)
	repo.deadline = &past
	repo.mu.Unlock()
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: turn.Position, Text: "my answer"})
	c.expectState(StateProcessing)
	var accepted AnswerAccepted
	c.expect(TypeAnswerAccepted, &accepted)
	if accepted.AnsweredCount != 1 || accepted.Duplicate {
		t.Fatalf("accepted = %+v", accepted)
	}
	c.expectState(StateTransitioning)
	var end SessionSync
	c.expect(TypeSessionSync, &end)
	if end.State != StateCompleted || end.AnsweredCount != 1 {
		t.Fatalf("sync after time up = %+v", end)
	}
	var completed SessionCompleted
	c.expect(TypeSessionCompleted, &completed)
	if completed.EndReason == nil || *completed.EndReason != string(domain.EndTimedOut) {
		t.Fatalf("completed = %+v, want end_reason timed_out", completed)
	}
	c.expectClose(websocket.CloseNormalClosure)
	if decider.count() != 0 {
		t.Fatalf("the follow-up decider ran %d times after the deadline", decider.count())
	}
	if turns := repo.storedTurns(); len(turns) != 1 || turns[0].Answer != "my answer" {
		t.Fatalf("stored turns = %+v", turns)
	}
}

func TestReconnectAfterTheDeadlineEndsInsteadOfAsking(t *testing.T) {
	repo := timedRepository(time.Now().Add(-time.Minute), "Q1", "Q2")
	repo.turns = []domain.Turn{{Position: 1, QuestionNumber: 1, Kind: domain.TurnCore, Question: "Q1", Answer: "one"}}
	h := followUpHarness(t, repo, nil, 0)
	c := h.dial()
	var sync SessionSync
	c.expect(TypeSessionSync, &sync)
	if sync.State != StateCompleted {
		t.Fatalf("sync = %+v", sync)
	}
	var completed SessionCompleted
	c.expect(TypeSessionCompleted, &completed)
	if completed.EndReason == nil || *completed.EndReason != string(domain.EndTimedOut) {
		t.Fatalf("completed = %+v", completed)
	}
	c.expectClose(websocket.CloseNormalClosure)
	for _, msg := range c.seen {
		if msg.Type == TypeInterviewerTurn {
			t.Fatal("a question was delivered after the deadline")
		}
	}
}

func TestPracticeSyncCarriesNoTimeLimit(t *testing.T) {
	h := followUpHarness(t, newMemoryRepository("Q1"), nil, 0)
	_, sync, turn := h.connect()
	if sync.TimeLimitSeconds != nil || sync.Deadline != nil || turn.Deadline != nil {
		t.Fatalf("practice sync limit=%v deadline=%v turn deadline=%v", sync.TimeLimitSeconds, sync.Deadline, turn.Deadline)
	}
}

// Review 07/12 #1: the greeting comes before the first question, so it must not start the clock.
func TestGreetingDoesNotStartTheClock(t *testing.T) {
	repo := timedRepository(time.Now().Add(time.Hour), "Q1", "Q2")
	repo.deadline = nil // no question delivered yet
	h := followUpHarness(t, repo, nil, 0, withGreeting())
	c := h.dial()
	c.expect(TypeSessionSync, nil)
	var greeting InterviewerTurn
	c.expect(TypeInterviewerTurn, &greeting)
	if greeting.Kind != "greeting" || greeting.Deadline != nil {
		t.Fatalf("greeting = %s, deadline %v", greeting.Kind, greeting.Deadline)
	}
	if repo.asked() {
		t.Fatal("the first question was delivered while the interviewer only greeted")
	}
	c.listen("played-greeting", 0)
	c.send(TypeReady, "ready-1", empty{})
	c.expectState(StateTransitioning)
	c.expectState(StateInterviewerSpeaking)
	var first InterviewerTurn
	c.expect(TypeInterviewerTurn, &first)
	if first.Kind != "core" || first.Position != 1 {
		t.Fatalf("first question = %+v", first)
	}
	if !repo.asked() {
		t.Fatal("the first question after ready was not delivered")
	}
}

// Review 07/12 #3: the deadline passes while the follow-up is decided: the follow-up is not asked, the
// session times out.
func TestDeadlinePassingDuringTheFollowUpDecisionEndsInsteadOfAsking(t *testing.T) {
	repo := timedRepository(time.Now().Add(150*time.Millisecond), "Q1", "Q2")
	decider := &followUpDecider{decide: func(domain.FollowUpContext) (domain.FollowUpProposal, error) {
		time.Sleep(250 * time.Millisecond)
		return domain.FollowUpProposal{FollowUp: true, Question: "Why that design?", Reason: internalReason}, nil
	}}
	h := followUpHarness(t, repo, decider, 3)
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: turn.Position, Text: "my answer"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.expectState(StateTransitioning)
	var sync SessionSync
	c.expect(TypeSessionSync, &sync)
	var completed SessionCompleted
	c.expect(TypeSessionCompleted, &completed)
	if completed.EndReason == nil || *completed.EndReason != string(domain.EndTimedOut) {
		t.Fatalf("completed = %+v", completed)
	}
	c.expectClose(websocket.CloseNormalClosure)
	if decider.count() != 1 {
		t.Fatalf("decider ran %d times, want the one decision that crossed the deadline", decider.count())
	}
	for _, msg := range c.seen {
		if msg.Type == TypeInterviewerTurn && bytes.Contains(msg.Data, []byte("Why that design?")) {
			t.Fatal("the follow-up was asked after the deadline")
		}
	}
}
