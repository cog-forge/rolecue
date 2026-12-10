package runtime

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

const (
	firstLead  = "Of course, let me repeat that. "
	secondLead = "Sure, here is the question again. "
)

// repeat asks for the open question again and reads the answer to the command.
func (c *client) repeat(id string, position int32) InterviewerTurn {
	c.t.Helper()
	c.send(TypeRepeat, id, Repeat{Position: position})
	var turn InterviewerTurn
	if msg := c.expect(TypeInterviewerRepeat, &turn); msg.ReplyTo != id {
		c.t.Fatalf("reply_to = %q, want %q", msg.ReplyTo, id)
	}
	return turn
}

func TestRepeatSaysALeadInThenTheQuestionAndChangesNothing(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions)
	c, _, _ := h.connect()
	// While the interviewer still speaks.
	first := c.repeat("repeat-1", 1)
	if first.Text != firstLead+"Tell me about yourself." || first.Position != 1 || first.Kind != "core" ||
		first.AudioStatus != AudioReady || first.Audio == nil {
		t.Fatalf("first repeat = %+v", first)
	}
	c.listen("played-1", 1)
	if second := c.repeat("repeat-2", 1); second.Text != secondLead+"Tell me about yourself." {
		t.Fatalf("second repeat = %q", second.Text)
	}
	delivered := 0
	sessions.set(func(f *fakeSessions) { delivered = f.deliverCalls })
	if answers, appends, completes := sessions.counts(); answers+appends+completes != 0 || delivered != 1 {
		t.Fatalf("answers=%d appends=%d completes=%d deliveries=%d", answers, appends, completes, delivered)
	}
	// The session is still listening: the next message is the answer's own.
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
}

func TestRepeatIsRefusedOutsideTheOpenQuestion(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions, withGreeting())
	c := h.dial()
	expectGreeting(t, c)
	c.send(TypeRepeat, "r-greeting", Repeat{Position: 0})
	c.expectError(CodeInvalidState)
	c.send(TypeReady, "ready-1", empty{})
	expectFirstQuestion(t, c, "ready-1")

	c.send(TypeRepeat, "r-wrong", Repeat{Position: 2})
	c.expectError(CodeInvalidState)
	c.send(TypeRepeat, "r-data", AnswerText{Position: 1, Text: "x"})
	c.expectError(CodeProtocolError)
	c.send(TypeRepeat, "", Repeat{Position: 1})
	c.expectError(CodeProtocolError)

	c.repeat("r-1", 1)
	c.send(TypeRepeat, "r-1", Repeat{Position: 1})
	var ack Ack
	c.expect(TypeAck, &ack)
	if !ack.Duplicate {
		t.Fatalf("ack = %+v", ack)
	}
}

func TestRepeatOfAFollowUpLeavesOutItsReaction(t *testing.T) {
	h := followUpHarness(t, newMemoryRepository("Q1", "Q2"), &followUpDecider{}, 1, withReactions(reactionDraws(0)))
	c, _, _ := h.connect()
	followUp, _ := c.answer(1, "one")
	if turn := c.repeat("r-1", followUp.Position); turn.Text != firstLead+followUpText(1) || turn.Kind != "follow_up" {
		t.Fatalf("repeat = %s %q", turn.Kind, turn.Text)
	}
}

func TestRepeatWithoutSpeechIsText(t *testing.T) {
	synth := tts.NewFake(tts.WithFakeError(tts.ErrUnavailable))
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Explain caching."), withSynthesizer(synth))
	c, _, _ := h.connect()
	turn := c.repeat("r-1", 1)
	if turn.Text != firstLead+"Explain caching." || turn.Audio != nil || turn.AudioStatus != AudioUnavailable {
		t.Fatalf("repeat = %+v", turn)
	}
}

func TestRepeatAfterTheDeadlineKeepsTheQuestionOpen(t *testing.T) {
	deadline := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	repo := timedRepository(deadline, "Q1", "Q2")
	h := followUpHarness(t, repo, nil, 0)
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)
	repo.mu.Lock()
	past := time.Now().Add(-time.Second)
	repo.deadline = &past
	repo.mu.Unlock()

	c.repeat("r-1", turn.Position)
	// The answer to the open question is still taken, then the session times out.
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: turn.Position, Text: "mine"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
}
