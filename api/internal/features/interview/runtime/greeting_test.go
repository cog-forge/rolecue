package runtime

import (
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/gorilla/websocket"
)

const wantGreeting = "Hi, I'm Minh, and I'll be your interviewer today. This is a practice interview for the Backend Developer role, with 2 questions. Take your time and answer as you would in a real interview. Whenever you're ready, let me know and we'll begin."

// expectGreeting requires the opening sync and the greeting turn of a fresh session.
func expectGreeting(t *testing.T, c *client) InterviewerTurn {
	t.Helper()
	var sync SessionSync
	c.expect(TypeSessionSync, &sync)
	if sync.State != StateInterviewerSpeaking || sync.Position == nil || *sync.Position != 0 ||
		sync.QuestionNumber == nil || *sync.QuestionNumber != 0 || sync.QuestionCount != 2 || sync.AnsweredCount != 0 {
		t.Fatalf("sync = %+v", sync)
	}
	var turn InterviewerTurn
	c.expect(TypeInterviewerTurn, &turn)
	if turn.Kind != "greeting" || turn.Position != 0 || turn.QuestionNumber != 0 || turn.QuestionCount != 2 || turn.Text != wantGreeting {
		t.Fatalf("greeting = %+v", turn)
	}
	return turn
}

// expectFirstQuestion requires the move from the greeting to the first core question.
func expectFirstQuestion(t *testing.T, c *client, readyID string) InterviewerTurn {
	t.Helper()
	msg := c.expect(TypeState, nil)
	if msg.ReplyTo != readyID || !strings.Contains(string(msg.Data), string(StateTransitioning)) {
		t.Fatalf("after ready got %s reply_to %q", msg.Data, msg.ReplyTo)
	}
	c.expectState(StateInterviewerSpeaking)
	var turn InterviewerTurn
	c.expect(TypeInterviewerTurn, &turn)
	if turn.Kind != "core" || turn.Position != 1 || turn.Text != "Tell me about yourself." {
		t.Fatalf("first question = %+v", turn)
	}
	return turn
}

func TestGreetingOpensFreshSession(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions, withGreeting())
	c := h.dial()
	greeting := expectGreeting(t, c)
	if greeting.AudioStatus != AudioReady || greeting.Audio == nil || len(greeting.Cues) == 0 {
		t.Fatalf("greeting performance = %s, %d cues", greeting.AudioStatus, len(greeting.Cues))
	}

	c.listen("played-greeting", 0)
	c.send(TypeReady, "ready-1", empty{})
	first := expectFirstQuestion(t, c, "ready-1")
	for _, cue := range first.Cues {
		if cue.Name == string(domain.GestureGreet) {
			t.Fatalf("the first question waves again after the greeting: %+v", first.Cues)
		}
	}

	// The rest of the interview runs as before.
	c.listen("played-1", 1)
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	if answers, appends, _ := sessions.counts(); answers != 1 || appends != 1 {
		t.Fatalf("answers=%d appends=%d", answers, appends)
	}
}

func TestGreetingIsOffUnlessConfigured(t *testing.T) {
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?"))
	_, _, turn := h.connect()
	if turn.Kind != "core" || turn.Position != 1 {
		t.Fatalf("turn = %+v", turn)
	}
}

func TestGreetingTakesNoAnswer(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions, withGreeting())
	c := h.dial()
	expectGreeting(t, c)
	c.listen("played-greeting", 0)

	c.send(TypeAnswerText, "answer-0", AnswerText{Position: 0, Text: "hello"})
	c.expectError(CodeInvalidState)
	c.send(TypeAnswerAudio, "audio-0", AnswerAudio{Position: 0, Chunk: 0, Final: true, MimeType: "audio/webm", Audio: webm("x")})
	c.expectError(CodeInvalidState)
	if _, appends, _ := sessions.counts(); appends != 0 {
		t.Fatalf("an answer to the greeting reached the service: %d appends", appends)
	}

	c.send(TypeReady, "ready-1", empty{})
	expectFirstQuestion(t, c, "ready-1")
}

func TestGreetingRepeatsUntilReady(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions, withGreeting())
	first := h.dial()
	expectGreeting(t, first)

	// A reload during the greeting greets again.
	second := h.dial()
	expectGreeting(t, second)
	first.expectClose(CloseSuperseded)

	second.send(TypeReady, "ready-1", empty{})
	expectFirstQuestion(t, second, "ready-1")

	// Once the Candidate said they are ready, a reconnect goes straight to the question.
	third := h.dial()
	var sync SessionSync
	third.expect(TypeSessionSync, &sync)
	if sync.Position == nil || *sync.Position != 1 {
		t.Fatalf("sync after ready = %+v", sync)
	}
	var turn InterviewerTurn
	third.expect(TypeInterviewerTurn, &turn)
	if turn.Kind != "core" || turn.Position != 1 {
		t.Fatalf("turn after ready = %+v", turn)
	}
}

func TestFreshStreamRestoresFirstQuestionAfterGreeting(t *testing.T) {
	repo := newMemoryRepository("Tell me about yourself.", "Why this role?")
	first := followUpHarness(t, repo, nil, 0, withGreeting()).dial()
	first.expect(TypeSessionSync, nil)
	var greeting InterviewerTurn
	first.expect(TypeInterviewerTurn, &greeting)
	if greeting.Kind != "greeting" {
		t.Fatalf("first turn = %s, want greeting", greeting.Kind)
	}
	first.send(TypeReady, "ready-1", empty{})
	asked := expectFirstQuestion(t, first, "ready-1")
	_ = first.ws.NetConn().Close()

	_, sync, restored := followUpHarness(t, repo, nil, 0, withGreeting()).connect()
	if sync.Resumed || !sync.RestoredQuestion || restored.Kind != "core" || restored.Text != asked.Text {
		t.Fatalf("sync = %+v, restored %s %q", sync, restored.Kind, restored.Text)
	}
	for _, cue := range restored.Cues {
		if cue.Name == domain.GestureGreet {
			t.Fatal("restoring the first question replayed the greeting gesture")
		}
	}
}

func TestReadyDuringGreetingSkipsIt(t *testing.T) {
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?"), withGreeting())
	c := h.dial()
	expectGreeting(t, c)
	// Ready while the greeting still plays: the interviewer moves on.
	c.send(TypeReady, "ready-1", empty{})
	expectFirstQuestion(t, c, "ready-1")
}

func TestReadyWithoutGreetingIsDuplicate(t *testing.T) {
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?"), withGreeting())
	c := h.dial()
	expectGreeting(t, c)
	c.send(TypeReady, "ready-1", empty{})
	expectFirstQuestion(t, c, "ready-1")

	// A second ready (another id, a double click) changes nothing.
	c.send(TypeReady, "ready-2", empty{})
	var ack Ack
	msg := c.expect(TypeAck, &ack)
	if msg.ReplyTo != "ready-2" || !ack.Duplicate {
		t.Fatalf("ack = %+v reply_to %q", ack, msg.ReplyTo)
	}
	// The same id again is a duplicate command.
	c.send(TypeReady, "ready-1", empty{})
	c.expect(TypeAck, &ack)
	if !ack.Duplicate {
		t.Fatalf("ack = %+v", ack)
	}
	c.listen("played-1", 1)
}

func TestReadyCarriesNoData(t *testing.T) {
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?"), withGreeting())
	c := h.dial()
	expectGreeting(t, c)
	c.send(TypeReady, "ready-1", AnswerText{Position: 0, Text: "x"})
	c.expectError(CodeProtocolError)
	c.send(TypeReady, "", empty{})
	c.expectError(CodeProtocolError)
}

func TestNoGreetingAfterAnswers(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	sessions.set(func(f *fakeSessions) { f.answers = []string{"an earlier answer"} })
	h := newHarness(t, sessions, withGreeting())
	_, sync, turn := h.connect()
	if sync.AnsweredCount != 1 || turn.Kind != "core" || turn.Position != 2 {
		t.Fatalf("sync = %+v turn = %+v", sync, turn)
	}
}

func TestGreetingCompletesNothingOnAnEmptySession(t *testing.T) {
	// A session with every question answered completes without a greeting.
	sessions := newFakeSessions(domain.TypePractice, "Only question.")
	sessions.set(func(f *fakeSessions) { f.answers = []string{"done"} })
	h := newHarness(t, sessions, withGreeting())
	c := h.dial()
	c.expect(TypeSessionSync, nil)
	c.expectState(StateCompleted)
	c.expect(TypeSessionCompleted, nil)
	c.expectClose(websocket.CloseNormalClosure)
}
