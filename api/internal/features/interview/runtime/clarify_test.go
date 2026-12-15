package runtime

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
	"github.com/google/uuid"
)

// clarifySessions is the fake sessions with the optional Clarifier the live engine looks for (KAN-414). It
// answers with a fixed clarification, can be held back to prove a pending reply, and keeps what it was asked.
type clarifySessions struct {
	*fakeSessions
	mu     sync.Mutex
	result domain.Clarification
	err    error
	asked  []domain.AskedQuestion
	asks   []string
	// gate, when set, holds every Clarify until it is closed; entered is signalled as each one starts.
	gate    chan struct{}
	entered chan struct{}
}

func newClarifySessions(kind domain.Type, result domain.Clarification, questions ...string) *clarifySessions {
	return &clarifySessions{fakeSessions: newFakeSessions(kind, questions...), result: result, entered: make(chan struct{}, 8)}
}

func (c *clarifySessions) Clarify(_ context.Context, _ uuid.UUID, _ string, _ uuid.UUID, question domain.AskedQuestion, ask string) (domain.Clarification, error) {
	c.mu.Lock()
	c.asked = append(c.asked, question)
	c.asks = append(c.asks, ask)
	gate, result, err := c.gate, c.result, c.err
	c.mu.Unlock()
	c.entered <- struct{}{}
	if gate != nil {
		<-gate
	}
	return result, err
}

func (c *clarifySessions) calls() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.asked)
}

// clarify asks for the open question to be explained and reads the reply to the command.
func (c *client) clarify(id string, position int32) InterviewerClarify {
	c.t.Helper()
	c.send(TypeClarify, id, Clarify{Position: position})
	var reply InterviewerClarify
	if msg := c.expect(TypeInterviewerClarify, &reply); msg.ReplyTo != id {
		c.t.Fatalf("reply_to = %q, want %q", msg.ReplyTo, id)
	}
	return reply
}

const (
	rephrasedLead = "Sure, let me put it another way. "
	approvedLead  = "Sure, let me explain what we are asking. "
)

func TestClarifySaysTheRephrasingAndChangesNothing(t *testing.T) {
	sessions := newClarifySessions(domain.TypePractice, domain.Clarification{Mode: domain.ClarifyRephrased, Text: "What does a cache do for you?"}, "Explain caching.", "Why this role?")
	h := serve(t, sessions)
	c, _, _ := h.connect()
	// While the interviewer still speaks.
	reply := c.clarify("clarify-1", 1)
	if reply.Text != rephrasedLead+"What does a cache do for you?" || reply.Mode != "rephrased" || reply.Position != 1 ||
		reply.Kind != "core" || reply.AudioStatus != AudioReady || reply.Audio == nil {
		t.Fatalf("reply = %+v", reply)
	}
	c.listen("played-1", 1)
	again := c.clarify("clarify-2", 1)
	if again.Text != "Of course, here is another way to say it. What does a cache do for you?" {
		t.Fatalf("second lead = %q", again.Text)
	}
	if answers, appends, completes := sessions.counts(); answers+appends+completes != 0 || sessions.deliverCalls != 1 {
		t.Fatalf("answers=%d appends=%d completes=%d deliveries=%d", answers, appends, completes, sessions.deliverCalls)
	}
	if sessions.calls() != 2 || sessions.asked[0].Text != "Explain caching." || sessions.asked[0].Position != 1 {
		t.Fatalf("asked = %+v", sessions.asked)
	}
	// Still listening: the next message is the answer's own.
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
}

func TestClarifyModesReachTheClient(t *testing.T) {
	approved := newClarifySessions(domain.TypeRecruitment, domain.Clarification{Mode: domain.ClarifyApproved, Text: "We ask what the service keeps."}, "Explain caching.")
	c, _, _ := serve(t, approved).connect()
	if got := c.clarify("c-1", 1); got.Mode != "approved" || got.Text != approvedLead+"We ask what the service keeps." {
		t.Fatalf("approved = %+v", got)
	}
	original := newClarifySessions(domain.TypeRecruitment, domain.Clarification{Mode: domain.ClarifyOriginal, Reason: domain.ClarifyNoText}, "Explain caching.")
	c, _, _ = serve(t, original).connect()
	got := c.clarify("c-1", 1)
	if got.Mode != "original" || got.Text != "I do not have more to add on this one, so here is the question again. Explain caching." {
		t.Fatalf("original = %+v", got)
	}
}

func TestClarifyFailureOrNoClarifierSaysTheQuestionAgain(t *testing.T) {
	failing := newClarifySessions(domain.TypePractice, domain.Clarification{}, "Explain caching.")
	failing.err = errors.New("the repository is down")
	c, _, _ := serve(t, failing).connect()
	got := c.clarify("c-1", 1)
	if got.Mode != "original" || got.Text != "Sorry, I could not put it another way just now. Here is the question again. Explain caching." {
		t.Fatalf("failing = %+v", got)
	}
	// Sessions without a Clarifier behave like a question with nothing to add.
	c, _, _ = newHarness(t, newFakeSessions(domain.TypePractice, "Explain caching.")).connect()
	if got := c.clarify("c-1", 1); got.Mode != "original" || got.Text != "I do not have more to add on this one, so here is the question again. Explain caching." {
		t.Fatalf("no clarifier = %+v", got)
	}
}

func TestClarifyWithoutSpeechIsText(t *testing.T) {
	synth := tts.NewFake(tts.WithFakeError(tts.ErrUnavailable))
	sessions := newClarifySessions(domain.TypePractice, domain.Clarification{Mode: domain.ClarifyRephrased, Text: "Say it simply."}, "Explain caching.")
	c, _, _ := serve(t, sessions, withSynthesizer(synth)).connect()
	got := c.clarify("c-1", 1)
	if got.Text != rephrasedLead+"Say it simply." || got.Audio != nil || got.AudioStatus != AudioUnavailable {
		t.Fatalf("reply = %+v", got)
	}
}

func TestClarifyIsRefusedOutsideTheOpenQuestion(t *testing.T) {
	sessions := newClarifySessions(domain.TypePractice, domain.Clarification{Mode: domain.ClarifyRephrased, Text: "Simply."}, "Tell me about yourself.", "Why this role?")
	h := serve(t, sessions, withGreeting())
	c := h.dial()
	expectGreeting(t, c)
	c.send(TypeClarify, "c-greeting", Clarify{Position: 0})
	c.expectError(CodeInvalidState)
	c.send(TypeReady, "ready-1", empty{})
	expectFirstQuestion(t, c, "ready-1")

	c.send(TypeClarify, "c-wrong", Clarify{Position: 2})
	c.expectError(CodeInvalidState)
	c.send(TypeClarify, "c-data", AnswerText{Position: 1, Text: "x"})
	c.expectError(CodeProtocolError)
	c.send(TypeClarify, "", Clarify{Position: 1})
	c.expectError(CodeProtocolError)
	if sessions.calls() != 0 {
		t.Fatalf("a refused command reached the service %d times", sessions.calls())
	}

	c.clarify("c-1", 1)
	c.send(TypeClarify, "c-1", Clarify{Position: 1})
	var ack Ack
	c.expect(TypeAck, &ack)
	if !ack.Duplicate || sessions.calls() != 1 {
		t.Fatalf("ack = %+v calls = %d", ack, sessions.calls())
	}
}

func TestClarifiesAskedWhilePendingShareOneReply(t *testing.T) {
	sessions := newClarifySessions(domain.TypePractice, domain.Clarification{Mode: domain.ClarifyRephrased, Text: "Simply."}, "Explain caching.")
	sessions.gate = make(chan struct{})
	c, _, _ := serve(t, sessions).connect()
	c.send(TypeClarify, "c-1", Clarify{Position: 1})
	<-sessions.entered
	c.send(TypeClarify, "c-2", Clarify{Position: 1})
	c.send(TypeClarify, "c-3", Clarify{Position: 1})
	// The commands are read in order, so the ping answered after them proves they were taken.
	c.send(TypePing, "ping-1", empty{})
	c.expect(TypePong, nil)
	close(sessions.gate)
	var reply InterviewerClarify
	if msg := c.expect(TypeInterviewerClarify, &reply); msg.ReplyTo != "c-3" {
		t.Fatalf("reply_to = %q, want the newest id", msg.ReplyTo)
	}
	if sessions.calls() != 1 {
		t.Fatalf("service calls = %d, want 1", sessions.calls())
	}
	// A repeat is independent of a clarification.
	if turn := c.repeat("r-1", 1); turn.Text != firstLead+"Explain caching." {
		t.Fatalf("repeat = %q", turn.Text)
	}
}

func TestAClarificationForAQuestionAnsweredMeanwhileIsDropped(t *testing.T) {
	sessions := newClarifySessions(domain.TypePractice, domain.Clarification{Mode: domain.ClarifyRephrased, Text: "Simply."}, "Q1", "Q2")
	sessions.gate = make(chan struct{})
	c, _, _ := serve(t, sessions).connect()
	c.listen("played-1", 1)
	c.send(TypeClarify, "c-1", Clarify{Position: 1})
	<-sessions.entered
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "mine"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.expectState(StateTransitioning)
	c.expectState(StateInterviewerSpeaking)
	c.expect(TypeInterviewerTurn, nil)
	close(sessions.gate)
	time.Sleep(100 * time.Millisecond)
	c.send(TypePing, "ping-1", empty{})
	c.expect(TypePong, nil)
	for _, msg := range c.seen {
		if msg.Type == TypeInterviewerClarify {
			t.Fatalf("a clarification of an answered question was sent: %s", c.types())
		}
	}
}

func TestAfterAReconnectTheOpenQuestionIsSentAgainNotTheClarification(t *testing.T) {
	sessions := newClarifySessions(domain.TypePractice, domain.Clarification{Mode: domain.ClarifyRephrased, Text: "Simply."}, "Explain caching.")
	h := serve(t, sessions)
	c, _, _ := h.connect()
	c.clarify("c-1", 1)
	_ = c.ws.Close()
	c, _, turn := h.connect()
	if turn.Text != "Explain caching." || turn.Position != 1 {
		t.Fatalf("turn after the reconnect = %+v", turn)
	}
	// It can be asked again on the new socket.
	if got := c.clarify("c-2", 1); got.Text != rephrasedLead+"Simply." && got.Text != "Of course, here is another way to say it. Simply." {
		t.Fatalf("after the reconnect = %q", got.Text)
	}
}

func TestClarifyAfterTheDeadlineStartsNoNewQuestionAndKeepsTheDeadline(t *testing.T) {
	deadline := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	repo := timedRepository(deadline, "Q1", "Q2")
	h := followUpHarness(t, repo, nil, 0)
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)
	before := c.clarify("c-1", turn.Position)
	if before.Deadline == nil || turn.Deadline == nil || *before.Deadline != *turn.Deadline {
		t.Fatalf("deadline = %v, turn deadline = %v", before.Deadline, turn.Deadline)
	}
	repo.mu.Lock()
	past := time.Now().Add(-time.Second)
	repo.deadline = &past
	repo.mu.Unlock()

	if got := c.clarify("c-2", turn.Position); got.Position != turn.Position || got.Mode != "approved" || got.Deadline == nil || *got.Deadline != *turn.Deadline {
		t.Fatalf("after the deadline = %+v", got)
	}
	// The answer to the open question is still taken, then the session times out.
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: turn.Position, Text: "mine"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
}

// The real service reaches its repository through the optional ClarifyStore; the in-memory one of these tests
// is a recruitment session whose question has an approved explanation, which is what the deadline test plays.
func (r *memoryRepository) ClarifyContext(context.Context, uuid.UUID, uuid.UUID, domain.AskedQuestion) (domain.ClarifyContext, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return domain.ClarifyContext{Type: r.kind, Approved: "Approved text."}, nil
}

func (r *memoryRepository) AppendRephrase(context.Context, uuid.UUID, uuid.UUID, int32, string, int32, int32) ([]string, bool, error) {
	return nil, false, errors.New("recruitment never stores a rephrasing")
}

func TestClarifyCarriesTheVoiceAskToTheService(t *testing.T) {
	sessions := newClarifySessions(domain.TypePractice, domain.Clarification{Mode: domain.ClarifyRephrased, Text: "Any queue, Kafka included."}, "How would you scale a queue?", "Why this role?")
	h := serve(t, sessions)
	c, _, _ := h.connect()
	c.send(TypeClarify, "ask-1", Clarify{Position: 1, Ask: "  Do you mean Kafka?  "})
	var reply InterviewerClarify
	c.expect(TypeInterviewerClarify, &reply)
	sessions.mu.Lock()
	defer sessions.mu.Unlock()
	if len(sessions.asks) != 1 || sessions.asks[0] != "Do you mean Kafka?" {
		t.Fatalf("asks = %q, want the trimmed ask", sessions.asks)
	}
}

func TestClarifyAskValidation(t *testing.T) {
	sessions := newClarifySessions(domain.TypePractice, domain.Clarification{Mode: domain.ClarifyRephrased, Text: "Simply."}, "How would you scale a queue?", "Why this role?")
	h := serve(t, sessions)
	c, _, _ := h.connect()
	c.send(TypeClarify, "ask-blank", map[string]any{"position": 1, "ask": "   "})
	c.expectError(CodeProtocolError)
	c.send(TypeClarify, "ask-long", Clarify{Position: 1, Ask: strings.Repeat("a", domain.MaxClarifyAskRunes+1)})
	c.expectError(CodeProtocolError)
	if sessions.calls() != 0 {
		t.Fatalf("an invalid ask reached the service %d times", sessions.calls())
	}
	c.clarify("ask-max", 1)
	if sessions.calls() != 1 {
		t.Fatal("a valid clarify without an ask must still work")
	}
}

func TestSessionSyncVoiceInterrupt(t *testing.T) {
	on := func(context.Context) bool { return true }
	for name, tc := range map[string]struct {
		kind    domain.Type
		enabled func(context.Context) bool
		want    bool
	}{
		"practice, on":    {domain.TypePractice, on, true},
		"recruitment, on": {domain.TypeRecruitment, on, false},
		"practice, off":   {domain.TypePractice, func(context.Context) bool { return false }, false},
		"practice, unset": {domain.TypePractice, nil, false},
	} {
		t.Run(name, func(t *testing.T) {
			h := serve(t, newFakeSessions(tc.kind, "Explain caching."), withGuards(Settings{VoiceInterrupt: tc.enabled}))
			_, sync, _ := h.connect()
			if sync.VoiceInterrupt != tc.want {
				t.Fatalf("voice_interrupt = %v, want %v", sync.VoiceInterrupt, tc.want)
			}
		})
	}
}
