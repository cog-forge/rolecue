package runtime

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/gorilla/websocket"
)

// These tests run the steering signal and the early stop (KAN-392, spec/SPEC-KAN-391-interview-policy.md)
// through the engine and the real service, over the in-memory repository.

// scriptedSignaler returns its labels in order, one per call; an empty label is a failed call.
type scriptedSignaler struct {
	mu     sync.Mutex
	labels []domain.Signal
	seen   []domain.SignalContext
}

func (s *scriptedSignaler) Signal(_ context.Context, in domain.SignalContext) (domain.Signal, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.seen = append(s.seen, in)
	if len(s.seen) > len(s.labels) || s.labels[len(s.seen)-1] == domain.SignalNone {
		return domain.SignalNone, errors.New("model unavailable")
	}
	return s.labels[len(s.seen)-1], nil
}

func (s *scriptedSignaler) contexts() []domain.SignalContext {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]domain.SignalContext(nil), s.seen...)
}

// noFollowUps declines every follow-up, so each core question ends right after its answer.
func noFollowUps() *followUpDecider {
	return &followUpDecider{decide: func(domain.FollowUpContext) (domain.FollowUpProposal, error) {
		return domain.FollowUpProposal{FollowUp: false, Reason: internalReason}, nil
	}}
}

func signalHarness(t *testing.T, repo *memoryRepository, decider *followUpDecider, signaler service.Signaler, live bizsettings.Source) *harness {
	t.Helper()
	svc, err := service.New(repo, service.Settings{FollowUpLimit: 1, FollowUpTimeout: 300 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	svc.SetFollowUpDecider(decider)
	if signaler != nil {
		svc.SetSignaler(signaler)
	}
	if live != nil {
		svc.SetSettingsSource(live)
	}
	return serve(t, svc)
}

// expectStoppedEarly reads the end of a session the early stop ended after an accepted answer or skip.
func (c *client) expectStoppedEarly() {
	c.t.Helper()
	c.expectState(StateTransitioning)
	c.expect(TypeSessionSync, nil)
	var done SessionCompleted
	c.expect(TypeSessionCompleted, &done)
	if done.EndReason == nil || *done.EndReason != string(domain.EndStoppedEarly) {
		c.t.Fatalf("session.completed = %+v, want end_reason stopped_early", done)
	}
	c.expectClose(websocket.CloseNormalClosure)
}

// answerAndStop answers the open core question and expects the early stop instead of a next turn.
func (c *client) answerAndStop(position int32, text string) {
	c.t.Helper()
	c.listen("played-"+text, position)
	c.send(TypeAnswerText, "answer-"+text, AnswerText{Position: position, Text: text})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.expectStoppedEarly()
}

// answerText is a distinct answer per position: the client derives its message ids from the text.
func answerText(position int32) string {
	return "answer-" + string(rune('0'+position))
}

func fourQuestions() *memoryRepository {
	return newMemoryRepository("Q1 design?", "Q2 queues?", "Q3 caching?", "Q4 testing?")
}

func TestThreeWeakCoreQuestionsInARowStopTheSessionEarly(t *testing.T) {
	repo := fourQuestions()
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalWeak, domain.SignalWeak, domain.SignalWeak}}
	c, _, _ := signalHarness(t, repo, noFollowUps(), signaler, nil).connect()

	c.answer(1, "not-sure")
	c.answer(2, "no-idea")
	c.answerAndStop(3, "pass")

	if repo.endReason == nil || *repo.endReason != domain.EndStoppedEarly {
		t.Fatalf("end reason = %v, want stopped_early", repo.endReason)
	}
	if got := len(repo.storedTurns()); got != 3 {
		t.Fatalf("turns = %d: question 4 must never be asked", got)
	}
	c.assertNothingHidden()
}

func TestAStrongAnswerBreaksTheRun(t *testing.T) {
	repo := fourQuestions()
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalWeak, domain.SignalStrong, domain.SignalWeak, domain.SignalWeak}}
	c, _, _ := signalHarness(t, repo, noFollowUps(), signaler, nil).connect()

	for position := int32(1); position <= 3; position++ {
		if _, more := c.answer(position, answerText(position)); !more {
			t.Fatalf("the session ended after question %d", position)
		}
	}
	if _, more := c.answer(4, answerText(4)); more {
		t.Fatal("the last answer must complete the session")
	}
	if repo.endReason == nil || *repo.endReason != domain.EndCompleted {
		t.Fatalf("end reason = %v, want completed", repo.endReason)
	}
}

// A model failure gives no signal, which breaks the run: a system failure never moves a Candidate toward a stop.
func TestAMissingSignalBreaksTheRun(t *testing.T) {
	repo := newMemoryRepository("Q1?", "Q2?", "Q3?", "Q4?", "Q5?")
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalWeak, domain.SignalNone, domain.SignalWeak, domain.SignalWeak}}
	c, _, _ := signalHarness(t, repo, noFollowUps(), signaler, nil).connect()

	for position := int32(1); position <= 4; position++ {
		if _, more := c.answer(position, answerText(position)); !more {
			t.Fatalf("the session ended after question %d", position)
		}
	}
	if repo.signals[2] != domain.SignalNone {
		t.Fatalf("a failed call stored %q", repo.signals[2])
	}
}

// Off focus counts only after the interviewer asked about the answer once; without a follow-up it is no signal.
func TestOffFocusWithoutAClarificationDoesNotCount(t *testing.T) {
	repo := fourQuestions()
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalOffFocus, domain.SignalOffFocus, domain.SignalOffFocus}}
	c, _, _ := signalHarness(t, repo, noFollowUps(), signaler, nil).connect()

	for position := int32(1); position <= 3; position++ {
		if _, more := c.answer(position, answerText(position)); !more {
			t.Fatalf("the session ended after question %d", position)
		}
	}
	for number := int32(1); number <= 3; number++ {
		if repo.signals[number] != domain.SignalNone {
			t.Fatalf("question %d stored %q without a clarification", number, repo.signals[number])
		}
	}
}

// The signal is taken once per core question, when it ends: after its follow-up, on everything answered.
func TestTheSignalIsTakenWhenTheCoreQuestionEnds(t *testing.T) {
	repo := fourQuestions()
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalStrong}}
	c, _, _ := signalHarness(t, repo, &followUpDecider{}, signaler, nil).connect()

	followUp, _ := c.answer(1, "core-answer")
	if followUp.Kind != "follow_up" || len(signaler.contexts()) != 0 {
		t.Fatalf("turn = %+v, signals taken = %d: no signal while a follow-up is open", followUp, len(signaler.contexts()))
	}
	c.listen("played-follow-up", followUp.Position)
	c.send(TypeAnswerText, "answer-follow-up", AnswerText{Position: followUp.Position, Text: "follow-up-answer"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	if turn := c.nextQuestion(); turn.QuestionNumber != 2 {
		t.Fatalf("next = %+v", turn)
	}
	seen := signaler.contexts()
	if len(seen) != 1 || seen[0].QuestionNumber != 1 || seen[0].FollowUps != 1 || len(seen[0].Exchanges) != 2 ||
		seen[0].Exchanges[1].Answer != "follow-up-answer" {
		t.Fatalf("signal contexts = %+v", seen)
	}
	if repo.signals[1] != domain.SignalStrong {
		t.Fatalf("stored signal = %q", repo.signals[1])
	}
}

// Three confirmed skips are three weak core questions, with no model call.
func TestThreeSkipsStopTheSessionEarly(t *testing.T) {
	repo := fourQuestions()
	c, _, _ := signalHarness(t, repo, noFollowUps(), nil, nil).connect()

	c.listen("played-1", 1)
	c.skip("s1", 1)
	c.nextQuestion()
	c.listen("played-2", 2)
	c.skip("s2", 2)
	c.nextQuestion()
	c.listen("played-3", 3)
	c.skip("s3", 3)
	c.expectStoppedEarly()
}

func TestTheAdminSwitchTurnsTheEarlyStopOff(t *testing.T) {
	repo := fourQuestions()
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalWeak, domain.SignalWeak, domain.SignalWeak, domain.SignalWeak}}
	live := bizsettings.Static{FollowUpsPerQuestion: 1, AdaptiveInterview: false}
	c, _, _ := signalHarness(t, repo, noFollowUps(), signaler, live).connect()

	for position := int32(1); position <= 3; position++ {
		if _, more := c.answer(position, answerText(position)); !more {
			t.Fatalf("the session ended after question %d with the stop off", position)
		}
	}
	// Signals are still stored for audit.
	if repo.signals[3] != domain.SignalWeak {
		t.Fatalf("stored signal = %q", repo.signals[3])
	}
}
