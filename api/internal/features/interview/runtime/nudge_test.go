package runtime

import (
	"context"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

const (
	firstNudge  = "Take your time. Start whenever you're ready."
	otherNudge  = "No rush. Begin when you've gathered your thoughts."
	secondNudge = "If you need more time to think, you can pause the timer."
	thirdNudge  = "I haven't heard anything yet. Could you check your microphone?"
)

// nudge asks for a line after silence and reads the answer to the command.
func (c *client) nudge(id string, position int32) InterviewerNudge {
	c.t.Helper()
	c.send(TypeNudge, id, Nudge{Position: position})
	var nudge InterviewerNudge
	if msg := c.expect(TypeInterviewerNudge, &nudge); msg.ReplyTo != id {
		c.t.Fatalf("reply_to = %q, want %q", msg.ReplyTo, id)
	}
	return nudge
}

func TestNudgeSpeaksALineAndChangesNothing(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions)
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	for i, want := range []string{firstNudge, secondNudge, thirdNudge} {
		got := c.nudge("nudge-"+string(rune('1'+i)), 1)
		if got.Attempt != i+1 || got.Text != want || got.Position != 1 || got.QuestionNumber != 1 ||
			got.Kind != "core" || got.AudioStatus != AudioReady || got.Audio == nil {
			t.Fatalf("nudge %d = %+v", i+1, got)
		}
		if len(got.Cues) != 2 || got.Cues[0].Name != domain.EmotionFriendly || got.Cues[1].Name != domain.GestureListen {
			t.Fatalf("nudge %d cues = %+v", i+1, got.Cues)
		}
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

func TestNudgeRotatesLinesAcrossQuestions(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions)
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	if got := c.nudge("n-1", 1); got.Text != firstNudge {
		t.Fatalf("first = %q", got.Text)
	}
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.expectState(StateTransitioning)
	c.expectState(StateInterviewerSpeaking)
	c.expect(TypeInterviewerTurn, nil)
	c.listen("played-2", 2)
	if got := c.nudge("n-2", 2); got.Attempt != 1 || got.Text != otherNudge {
		t.Fatalf("next question = %+v", got)
	}
}

func TestFourthNudgeIsRefusedAlsoAfterReconnect(t *testing.T) {
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Q1", "Q2"))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.nudge("n-1", 1)
	c.nudge("n-2", 1)
	c.nudge("n-3", 1)
	c.send(TypeNudge, "n-4", Nudge{Position: 1})
	c.expectError(CodeInvalidState)

	_ = c.ws.Close()
	c, _, _ = h.connect()
	c.listen("played-again", 1)
	c.send(TypeNudge, "n-5", Nudge{Position: 1})
	c.expectError(CodeInvalidState)
}

func TestNudgeIsRefusedOutsideAnOpenAnswer(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions, withGreeting())
	c := h.dial()
	expectGreeting(t, c)
	c.send(TypeNudge, "n-greeting", Nudge{Position: 0})
	c.expectError(CodeInvalidState)
	c.send(TypeReady, "ready-1", empty{})
	expectFirstQuestion(t, c, "ready-1")

	c.send(TypeNudge, "n-speaking", Nudge{Position: 1})
	c.expectError(CodeInvalidState)
	c.listen("played-1", 1)
	c.send(TypeNudge, "n-wrong", Nudge{Position: 2})
	c.expectError(CodeInvalidState)
	c.send(TypeNudge, "n-data", AnswerText{Position: 1, Text: "x"})
	c.expectError(CodeProtocolError)
	c.send(TypeNudge, "", Nudge{Position: 1})
	c.expectError(CodeProtocolError)

	c.nudge("n-1", 1)
	c.send(TypeNudge, "n-1", Nudge{Position: 1})
	var ack Ack
	c.expect(TypeAck, &ack)
	if !ack.Duplicate {
		t.Fatalf("ack = %+v", ack)
	}

	// A draft means the Candidate has spoken.
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.draft("a1")
	c.send(TypeNudge, "n-draft", Nudge{Position: 1})
	c.expectError(CodeInvalidState)
}

func TestNudgeWithoutSpeechIsText(t *testing.T) {
	synth := tts.NewFake(tts.WithFakeError(tts.ErrUnavailable))
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Explain caching."), withSynthesizer(synth))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	got := c.nudge("n-1", 1)
	if got.Text != firstNudge || got.Audio != nil || got.AudioStatus != AudioUnavailable || len(got.Cues) != 0 {
		t.Fatalf("nudge = %+v", got)
	}
}

// slowSpeech holds back every text starting with prefix until release closes, counting those calls.
type slowSpeech struct {
	tts.Synthesizer
	prefix  string
	release chan struct{}
	calls   *atomic.Int32
}

func newSlowSpeech(prefix string) slowSpeech {
	return slowSpeech{Synthesizer: tts.NewFake(), prefix: prefix, release: make(chan struct{}), calls: new(atomic.Int32)}
}

func (s slowSpeech) Synthesize(ctx context.Context, request tts.Request) (tts.Result, error) {
	if strings.HasPrefix(request.Text, s.prefix) {
		s.calls.Add(1)
		select {
		case <-s.release:
		case <-ctx.Done():
			return tts.Result{}, ctx.Err()
		}
	}
	return s.Synthesizer.Synthesize(ctx, request)
}

// answersWhileSpeechIsHeld sends command, then answers question 1 before its speech is ready, and checks
// that nothing is said for the answered question afterwards.
func answersWhileSpeechIsHeld(t *testing.T, synth slowSpeech, command string, data any) {
	t.Helper()
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Q1", "Q2"), withSynthesizer(synth))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.send(command, "cmd-1", data)
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.expectState(StateTransitioning)
	c.expectState(StateInterviewerSpeaking)
	c.expect(TypeInterviewerTurn, nil)

	close(synth.release)
	time.Sleep(100 * time.Millisecond)
	c.send(TypePing, "", empty{})
	c.expect(TypePong, nil)
}

func TestSlowNudgeSpeechDoesNotDelayTheAnswer(t *testing.T) {
	answersWhileSpeechIsHeld(t, newSlowSpeech(firstNudge), TypeNudge, Nudge{Position: 1})
}

func TestSlowRepeatSpeechDoesNotDelayTheAnswer(t *testing.T) {
	answersWhileSpeechIsHeld(t, newSlowSpeech(firstLead), TypeRepeat, Repeat{Position: 1})
}

func TestRepeatsAskedWhileSpeechIsPendingShareOneSynthesis(t *testing.T) {
	synth := newSlowSpeech(firstLead)
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Q1"), withSynthesizer(synth))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	for _, id := range []string{"r-1", "r-2", "r-3"} {
		c.send(TypeRepeat, id, Repeat{Position: 1})
	}
	// A pong shows the three were read.
	c.send(TypePing, "", empty{})
	c.expect(TypePong, nil)
	close(synth.release)
	var turn InterviewerTurn
	if msg := c.expect(TypeInterviewerRepeat, &turn); msg.ReplyTo != "r-3" {
		t.Fatalf("reply_to = %q, want the newest command", msg.ReplyTo)
	}
	if calls := synth.calls.Load(); calls != 1 || turn.AudioStatus != AudioReady || turn.Text != firstLead+"Q1" {
		t.Fatalf("calls = %d, repeat = %s %q", calls, turn.AudioStatus, turn.Text)
	}
}

func TestDeviceReminder(t *testing.T) {
	c, _, _ := newHarness(t, newFakeSessions(domain.TypePractice, "Tell me about yourself.")).connect()
	c.listen("played", 1)
	c.send(TypeNudge, "unknown", Nudge{Position: 1, Reason: "unknown"})
	c.expectError(CodeProtocolError)
	for i, reason := range []string{"mic-off", "mic-lost", "camera-lost"} {
		c.send(TypeNudge, reason, Nudge{Position: 1, Reason: reason})
		var got InterviewerNudge
		c.expect(TypeInterviewerNudge, &got)
		if got.Attempt != i+1 || got.Audio == nil || got.Text != deviceLines[reason][i%2] {
			t.Fatalf("unexpected reminder %+v", got)
		}
	}
	if c.nudge("silence", 1).Text != firstNudge {
		t.Fatal("silence allowance changed")
	}
	c.send(TypeNudge, "fourth", Nudge{Position: 1, Reason: "mic-off"})
	c.expectError(CodeInvalidState)
}
