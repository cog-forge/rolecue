package runtime

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
	"github.com/gorilla/websocket"
)

// The closing line (KAN-415) runs over the real service and the in-memory repository, so the end reason is the
// one the end path stores.

// withClosing turns the closing line on, as the API wires it, with a fixed random source.
func withClosing(intn func(int) int) harnessOption {
	return func(c *harnessConfig) { c.settings.Closing, c.intn = true, intn }
}

func closingDraws(idx int) func(int) int { return func(int) int { return idx } }

// closingHarness is the engine over the real service with the closing on and the signal and decider given.
func closingHarness(t *testing.T, repo *memoryRepository, decider *followUpDecider, signaler service.Signaler, opts ...harnessOption) *harness {
	t.Helper()
	svc, err := service.New(repo, service.Settings{FollowUpLimit: 1, FollowUpTimeout: 300 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	if decider != nil {
		svc.SetFollowUpDecider(decider)
	}
	if signaler != nil {
		svc.SetSignaler(signaler)
	}
	h := serve(t, svc, append([]harnessOption{withClosing(closingDraws(2))}, opts...)...)
	svc.SetEndNotifier(h.engine.Hub())
	return h
}

// answerToTheEnd answers the open question by text and returns the messages that follow the acceptance, up to
// the 1000 close.
func (c *client) answerToTheEnd(position int32, text string) []received {
	c.t.Helper()
	c.listen("played-"+text, position)
	c.send(TypeAnswerText, "answer-"+text, AnswerText{Position: position, Text: text})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	return c.untilClosed()
}

func (c *client) untilClosed() []received {
	c.t.Helper()
	var out []received
	for {
		_ = c.ws.SetReadDeadline(time.Now().Add(5 * time.Second))
		_, data, err := c.ws.ReadMessage()
		var closeErr *websocket.CloseError
		if errors.As(err, &closeErr) {
			if closeErr.Code != websocket.CloseNormalClosure {
				c.t.Fatalf("closed with %d, want 1000", closeErr.Code)
			}
			return out
		}
		if err != nil {
			c.t.Fatalf("read: %v (messages so far: %s)", err, c.types())
		}
		msg := decodeReceived(c.t, data)
		c.seen = append(c.seen, msg)
		out = append(out, msg)
	}
}

func decodeReceived(t *testing.T, data []byte) received {
	t.Helper()
	var msg received
	if err := json.Unmarshal(data, &msg); err != nil {
		t.Fatalf("decode %s: %v", data, err)
	}
	return msg
}

func decodeTurn(t *testing.T, msg received) InterviewerTurn {
	t.Helper()
	var turn InterviewerTurn
	if err := json.Unmarshal(msg.Data, &turn); err != nil {
		t.Fatalf("decode turn %s: %v", msg.Data, err)
	}
	return turn
}

func typesOf(messages []received) []string {
	out := make([]string, len(messages))
	for i, m := range messages {
		out[i] = m.Type
	}
	return out
}

func closingOf(t *testing.T, messages []received) (InterviewerTurn, bool) {
	t.Helper()
	for _, m := range messages {
		if m.Type == TypeInterviewerTurn {
			return decodeTurn(t, m), true
		}
	}
	return InterviewerTurn{}, false
}

func TestCompletedSessionIsClosedWithAFittingLine(t *testing.T) {
	repo := newMemoryRepository("Q1")
	h := closingHarness(t, repo, noFollowUps(), nil)
	c, _, turn := h.connect()
	rest := c.answerToTheEnd(turn.Position, "one")

	want := []string{TypeState, TypeInterviewerTurn, TypeState, TypeSessionCompleted}
	if got := typesOf(rest); !slices.Equal(got, want) {
		t.Fatalf("messages = %v, want %v", got, want)
	}
	closing, _ := closingOf(t, rest)
	pool := domain.ClosingPool(domain.EndCompleted)
	if closing.Kind != KindClosing || closing.Text != pool[2] || closing.Position != 2 || closing.QuestionNumber != 0 || closing.QuestionCount != 1 {
		t.Fatalf("closing = %+v, want kind closing, %q, position 2, question number 0", closing, pool[2])
	}
	if closing.AudioStatus != AudioReady || len(closing.Words) == 0 || len(closing.Cues) == 0 || closing.Cues[0].OffsetMs != 0 {
		t.Fatalf("closing is not a spoken, cued turn: %+v", closing)
	}
	if closing.Deadline != nil {
		t.Fatalf("closing deadline = %v, want none", *closing.Deadline)
	}
	if turns := repo.storedTurns(); len(turns) != 1 {
		t.Fatalf("stored %d turns, want the answer only", len(turns))
	}
	if repo.endReason == nil || *repo.endReason != domain.EndCompleted {
		t.Fatalf("end reason = %v", repo.endReason)
	}
}

func TestClosingIsSaidOnceAndOnlyWhenTheSessionEndsAfterAnAnswer(t *testing.T) {
	repo := newMemoryRepository("Q1")
	h := closingHarness(t, repo, noFollowUps(), nil)
	c, _, turn := h.connect()
	c.answerToTheEnd(turn.Position, "one")

	// A reconnect to the ended session is told the end, never a closing line again.
	again := h.dial()
	again.expect(TypeSessionSync, nil)
	again.expect(TypeSessionCompleted, nil)
	again.expectClose(websocket.CloseNormalClosure)
	for _, m := range again.seen {
		if m.Type == TypeInterviewerTurn {
			t.Fatal("a reconnect replayed a turn after the end")
		}
	}
}

func TestTimeUpAfterAnAnswerIsClosedAsTimedOut(t *testing.T) {
	repo := timedRepository(time.Now().Add(time.Hour), "Q1", "Q2")
	h := closingHarness(t, repo, nil, nil)
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)
	repo.mu.Lock()
	past := time.Now().Add(-time.Second)
	repo.deadline = &past
	repo.mu.Unlock()
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: turn.Position, Text: "my answer"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.expectState(StateTransitioning)
	rest := c.untilClosed()

	want := []string{TypeInterviewerTurn, TypeSessionSync, TypeSessionCompleted}
	if got := typesOf(rest); !slices.Equal(got, want) {
		t.Fatalf("messages = %v, want %v", got, want)
	}
	closing, _ := closingOf(t, rest)
	if closing.Kind != KindClosing || closing.Text != domain.ClosingPool(domain.EndTimedOut)[2] {
		t.Fatalf("closing = %s %q, want the timed_out line", closing.Kind, closing.Text)
	}
	if turns := repo.storedTurns(); len(turns) != 1 || turns[0].Answer != "my answer" {
		t.Fatalf("stored turns = %+v: the late answer must still be stored", turns)
	}
}

func TestDeadlinePassingWhileTheNextTurnIsPreparedIsClosedAsTimedOut(t *testing.T) {
	repo := timedRepository(time.Now().Add(150*time.Millisecond), "Q1", "Q2")
	decider := &followUpDecider{decide: func(domain.FollowUpContext) (domain.FollowUpProposal, error) {
		time.Sleep(250 * time.Millisecond)
		return domain.FollowUpProposal{FollowUp: true, Question: "Why that design?", Reason: internalReason}, nil
	}}
	h := closingHarness(t, repo, decider, nil)
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: turn.Position, Text: "my answer"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.expectState(StateTransitioning)
	rest := c.untilClosed()

	closing, ok := closingOf(t, rest)
	if !ok || closing.Kind != KindClosing || closing.Text != domain.ClosingPool(domain.EndTimedOut)[2] {
		t.Fatalf("messages = %v, closing = %+v: want only the timed_out closing, never the follow-up", typesOf(rest), closing)
	}
}

func TestEarlyStopIsClosedNeutrally(t *testing.T) {
	repo := fourQuestions()
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalWeak, domain.SignalWeak, domain.SignalWeak}}
	h := closingHarness(t, repo, noFollowUps(), signaler)
	c, _, _ := h.connect()
	c.answer(1, "not-sure")
	c.answer(2, "no-idea")
	rest := c.answerToTheEnd(3, "pass")

	closing, ok := closingOf(t, rest)
	if !ok || closing.Kind != KindClosing || closing.Text != domain.ClosingPool(domain.EndStoppedEarly)[2] {
		t.Fatalf("messages = %v, closing = %+v: want the stopped_early closing", typesOf(rest), closing)
	}
	if repo.endReason == nil || *repo.endReason != domain.EndStoppedEarly {
		t.Fatalf("end reason = %v", repo.endReason)
	}
}

func TestLeavingHasNoClosing(t *testing.T) {
	repo := newMemoryRepository("Q1", "Q2", "Q3")
	svc, err := service.New(repo, service.Settings{})
	if err != nil {
		t.Fatal(err)
	}
	h := serve(t, svc, withClosing(closingDraws(0)))
	svc.SetEndNotifier(h.engine.Hub())
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)
	if _, err := svc.Complete(context.Background(), testCandidate, "candidate", testSession); err != nil {
		t.Fatalf("leave: %v", err)
	}
	rest := c.untilClosed()
	if got, want := typesOf(rest), []string{TypeSessionSync, TypeSessionCompleted}; !slices.Equal(got, want) {
		t.Fatalf("messages after leave = %v, want %v", got, want)
	}
}

func TestClosingIsTextOnlyWhenSpeechFailsAndTheSessionStillEnds(t *testing.T) {
	repo := newMemoryRepository("Q1")
	h := closingHarness(t, repo, noFollowUps(), nil, withSynthesizer(tts.NewFake(tts.WithFakeError(tts.ErrUnavailable))))
	c, _, turn := h.connect()
	rest := c.answerToTheEnd(turn.Position, "one")
	closing, ok := closingOf(t, rest)
	if !ok || closing.Text != domain.ClosingPool(domain.EndCompleted)[2] {
		t.Fatalf("messages = %v: want the closing as text", typesOf(rest))
	}
	if closing.AudioStatus == AudioReady || closing.Audio != nil || len(closing.Cues) != 0 {
		t.Fatalf("a failed synthesis must leave a text-only turn: %+v", closing)
	}
	if got := typesOf(rest); got[len(got)-1] != TypeSessionCompleted {
		t.Fatalf("messages = %v: the session must still end", got)
	}
}

func TestNoClosingWhenItIsOff(t *testing.T) {
	repo := newMemoryRepository("Q1")
	svc, err := service.New(repo, service.Settings{FollowUpLimit: 1, FollowUpTimeout: 300 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	svc.SetFollowUpDecider(noFollowUps())
	h := serve(t, svc)
	c, _, turn := h.connect()
	rest := c.answerToTheEnd(turn.Position, "one")
	if got, want := typesOf(rest), []string{TypeState, TypeState, TypeSessionCompleted}; !slices.Equal(got, want) {
		t.Fatalf("messages = %v, want %v", got, want)
	}
}
