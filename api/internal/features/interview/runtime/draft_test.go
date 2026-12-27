package runtime

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gorilla/websocket"
)

type confidenceTranscriber struct {
	Transcriber
	score atomic.Pointer[float64]
}

func (t *confidenceTranscriber) Transcribe(ctx context.Context, audio Audio) (Transcript, error) {
	transcript, err := t.Transcriber.Transcribe(ctx, audio)
	transcript.Confidence = t.score.Load()
	return transcript, err
}

func TestDraftConfidenceFollowsTheReviewedTake(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Q1", "Q2")
	transcriber := &confidenceTranscriber{Transcriber: NewFakeTranscriber()}
	threshold, low := 0.70, 0.69
	transcriber.score.Store(&low)
	h := newHarness(t, sessions, withTranscriber(transcriber), withGuards(Settings{STTConfidenceThreshold: threshold}))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	if draft := c.draft("a1"); !draft.LowConfidence || draft.Take != 1 {
		t.Fatalf("first draft = %+v", draft)
	}

	_ = c.ws.Close()
	c, _, restored := h.reconnect()
	if !restored.LowConfidence {
		t.Fatal("lost confidence hint on reconnect")
	}
	c.listen("played-again", 1)
	transcriber.score.Store(nil)
	c.send(TypeAnswerAudio, "a2", recorded(1, "append", 1))
	if draft := c.draft("a2"); !draft.LowConfidence || draft.Take != 2 {
		t.Fatalf("appended draft = %+v", draft)
	}
	transcriber.score.Store(&threshold)
	c.send(TypeAnswerAudio, "a3", recorded(1, "replace", 2))
	if draft := c.draft("a3"); draft.LowConfidence || draft.Take != 3 {
		t.Fatalf("replacement draft = %+v", draft)
	}
	if accepted := c.confirm("confirm", 1, 3); accepted.AnsweredCount != 1 {
		t.Fatalf("accepted = %+v", accepted)
	}
}

func TestDisabledConfidenceHidesPersistedHint(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Q1")
	sessions.set(func(f *fakeSessions) {
		f.draft = &domain.AnswerDraft{Position: 1, Kind: domain.TurnCore, Transcript: "answer", Take: 1, LowConfidence: true}
	})
	if _, _, draft := newHarness(t, sessions).reconnect(); draft.LowConfidence {
		t.Fatalf("disabled hint sent with restored draft: %+v", draft)
	}
}

// recorded is one whole spoken answer in one chunk.
func recorded(position int32, mode string, base int32) AnswerAudio {
	return AnswerAudio{Position: position, Final: true, MimeType: "audio/webm", Audio: webm("speech"), Mode: mode, BaseTake: base}
}

// reviewing connects a two-question session and listens at position 1.
func reviewing(t *testing.T) (*harness, *client, *FakeTranscriber, *fakeSessions) {
	t.Helper()
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	transcriber := NewFakeTranscriber()
	h := newHarness(t, sessions, withTranscriber(transcriber))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	return h, c, transcriber, sessions
}

// nextQuestion reads the turn that follows a stored answer.
func (c *client) nextQuestion() InterviewerTurn {
	c.t.Helper()
	c.expectState(StateTransitioning)
	c.expectState(StateInterviewerSpeaking)
	var turn InterviewerTurn
	c.expect(TypeInterviewerTurn, &turn)
	return turn
}

func TestSpokenAnswerIsStoredOnlyOnConfirm(t *testing.T) {
	_, c, transcriber, sessions := reviewing(t)
	transcriber.SetText("I build payment APIs.")
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	draft := c.draft("a1")
	if draft.Position != 1 || draft.Take != 1 || draft.Transcript != "I build payment APIs." {
		t.Fatalf("draft = %+v", draft)
	}
	if answers, appends, _ := sessions.counts(); answers+appends != 0 {
		t.Fatalf("stored before confirming: %d", answers)
	}
	accepted := c.confirm("c1", 1, 1)
	if accepted.AnsweredCount != 1 || accepted.Transcript == nil || *accepted.Transcript != draft.Transcript {
		t.Fatalf("accepted = %+v", accepted)
	}
	if turn := c.nextQuestion(); turn.Position != 2 {
		t.Fatalf("next position = %d", turn.Position)
	}
}

func TestRecordAgainAndAddMore(t *testing.T) {
	_, c, transcriber, sessions := reviewing(t)
	transcriber.SetText("first")
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.draft("a1")
	transcriber.SetText("second")
	c.send(TypeAnswerAudio, "a2", recorded(1, "replace", 1))
	if draft := c.draft("a2"); draft.Take != 2 || draft.Transcript != "second" {
		t.Fatalf("after record again = %+v", draft)
	}
	transcriber.SetText("third")
	c.send(TypeAnswerAudio, "a3", recorded(1, "append", 2))
	if draft := c.draft("a3"); draft.Take != 3 || draft.Transcript != "second third" {
		t.Fatalf("after add more = %+v", draft)
	}
	transcriber.SetText("again")
	for base := int32(3); base < 6; base++ {
		id := fmt.Sprintf("r%d", base)
		c.send(TypeAnswerAudio, id, recorded(1, "replace", base))
		if draft := c.draft(id); draft.Take != base+1 {
			t.Fatalf("take %d = %+v", base+1, draft)
		}
	}
	c.confirm("c1", 1, 6)
	sessions.set(func(f *fakeSessions) {
		if len(f.answers) != 1 || f.answers[0] != "again" {
			t.Errorf("stored = %q", f.answers)
		}
	})
}

func TestEditedDraftIsWhatIsStored(t *testing.T) {
	_, c, transcriber, sessions := reviewing(t)
	transcriber.SetText("I use cough car")
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.draft("a1")
	transcriber.SetText("with Go")
	more := recorded(1, "append", 1)
	more.BaseText = "I use Kafka"
	c.send(TypeAnswerAudio, "a2", more)
	if draft := c.draft("a2"); draft.Transcript != "I use Kafka with Go" {
		t.Fatalf("draft = %+v", draft)
	}
	c.send(TypeAnswerConfirm, "c1", AnswerConfirm{Position: 1, Take: 2, Text: "  I use Kafka and Go.  "})
	c.expectState(StateProcessing)
	var accepted AnswerAccepted
	c.expect(TypeAnswerAccepted, &accepted)
	if accepted.Transcript == nil || *accepted.Transcript != "I use Kafka and Go." {
		t.Fatalf("accepted = %+v", accepted)
	}
	sessions.set(func(f *fakeSessions) {
		if len(f.answers) != 1 || f.answers[0] != "I use Kafka and Go." {
			t.Errorf("stored = %q", f.answers)
		}
	})
}

func TestResentRecordingIsAppliedOnce(t *testing.T) {
	_, c, transcriber, _ := reviewing(t)
	transcriber.SetText("one")
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.draft("a1")
	transcriber.SetText("two")
	c.send(TypeAnswerAudio, "a2", recorded(1, "append", 1))
	c.draft("a2")
	calls := len(transcriber.Calls())

	// The same recording under a new id, as after an API restart: it builds on a take that is gone.
	c.send(TypeAnswerAudio, "a3", recorded(1, "append", 1))
	var draft AnswerDraft
	if msg := c.expect(TypeAnswerDraft, &draft); msg.ReplyTo != "a3" || draft.Transcript != "one two" || draft.Take != 2 {
		t.Fatalf("resent = %s %+v", msg.ReplyTo, draft)
	}
	c.send(TypeAnswerAudio, "a2", recorded(1, "append", 1))
	var ack Ack
	c.expect(TypeAck, &ack)
	if !ack.Duplicate || len(transcriber.Calls()) != calls {
		t.Fatalf("ack = %+v calls = %d", ack, len(transcriber.Calls()))
	}
}

func TestFailedRetakeKeepsTheDraft(t *testing.T) {
	_, c, transcriber, sessions := reviewing(t)
	transcriber.SetText("kept")
	transcriber.SetDuration(2 * time.Minute)
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.draft("a1")

	transcriber.SetError(ErrNoSpeech)
	c.send(TypeAnswerAudio, "a2", recorded(1, "replace", 1))
	c.expectState(StateProcessing)
	c.expectError(CodeSTTNoSpeech)
	c.expectState(StateListening)

	transcriber.SetError(nil)
	transcriber.SetDuration(90 * time.Second)
	c.send(TypeAnswerAudio, "a3", recorded(1, "append", 1))
	c.expectState(StateProcessing)
	c.expectError(CodeAnswerTooLong)
	c.expectState(StateListening)

	// Neither failure used a recording or touched the draft.
	c.confirm("c1", 1, 1)
	sessions.set(func(f *fakeSessions) {
		if len(f.answers) != 1 || f.answers[0] != "kept" {
			t.Errorf("stored = %q", f.answers)
		}
	})
}

func TestConfirmGuards(t *testing.T) {
	_, c, _, sessions := reviewing(t)
	c.send(TypeAnswerConfirm, "c0", AnswerConfirm{Position: 1, Take: 1})
	c.expectError(CodeInvalidState)
	c.send(TypeAnswerAudio, "bad", recorded(1, "prepend", 0))
	c.expectError(CodeProtocolError)
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.draft("a1")
	c.send(TypeAnswerConfirm, "c1", AnswerConfirm{Position: 1, Take: 2})
	c.expectError(CodeDraftOutOfDate)
	c.expect(TypeAnswerDraft, nil)
	c.confirm("c2", 1, 1)
	c.nextQuestion()
	c.send(TypeAnswerConfirm, "c3", AnswerConfirm{Position: 1, Take: 1})
	var accepted AnswerAccepted
	c.expect(TypeAnswerAccepted, &accepted)
	if !accepted.Duplicate {
		t.Fatalf("accepted = %+v", accepted)
	}
	if answers, _, _ := sessions.counts(); answers != 1 {
		t.Fatalf("answers = %d", answers)
	}
}

func TestTypedAnswerDropsTheDraft(t *testing.T) {
	_, c, _, sessions := reviewing(t)
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.draft("a1")
	c.send(TypeAnswerText, "t1", AnswerText{Position: 1, Text: "typed instead"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.nextQuestion()
	sessions.set(func(f *fakeSessions) {
		if f.draft != nil || len(f.answers) != 1 || f.answers[0] != "typed instead" {
			t.Errorf("answers = %q draft = %+v", f.answers, f.draft)
		}
	})
}

// reconnect dials again and reads the sync, the open turn and its draft.
func (h *harness) reconnect() (*client, InterviewerTurn, AnswerDraft) {
	h.t.Helper()
	c, _, turn := h.connect()
	var draft AnswerDraft
	if msg := c.expect(TypeAnswerDraft, &draft); msg.ReplyTo != "" {
		h.t.Fatalf("draft on connect replies to %q", msg.ReplyTo)
	}
	return c, turn, draft
}

func TestDraftReturnsAfterReconnect(t *testing.T) {
	h, c, _, sessions := reviewing(t)
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	saved := c.draft("a1")
	_ = c.ws.Close()

	again, turn, draft := h.reconnect()
	if turn.Position != 1 || draft != saved {
		t.Fatalf("turn = %d draft = %+v, want %+v", turn.Position, draft, saved)
	}
	again.listen("played-again", 1)
	again.confirm("c1", 1, 1)

	// After an API restart (a new hub) a session with a draft is not greeted again.
	sessions.set(func(f *fakeSessions) {
		f.answers = nil
		f.draft = &domain.AnswerDraft{Position: 1, Kind: domain.TurnCore, Transcript: "x", Take: 1}
	})
	restarted := newHarness(t, sessions, withGreeting())
	if _, turn, _ := restarted.reconnect(); turn.Kind != "core" {
		t.Fatalf("kind = %s, want the question", turn.Kind)
	}
}

func TestFollowUpDraftReturnsAfterReconnect(t *testing.T) {
	h := followUpHarness(t, newMemoryRepository("Q1", "Q2"), &followUpDecider{}, 1)
	c, _, _ := h.connect()
	followUp, _ := c.answer(1, "one")
	c.listen("played-f", followUp.Position)
	c.send(TypeAnswerAudio, "a1", recorded(followUp.Position, "", 0))
	c.draft("a1")
	_ = c.ws.Close()
	_, turn, draft := h.reconnect()
	if turn.Kind != "follow_up" || turn.Text != followUp.Text || draft.Position != followUp.Position {
		t.Fatalf("turn = %s %q draft = %+v", turn.Kind, turn.Text, draft)
	}
}

func TestRecordingAfterTheDeadlineIsStoredWithoutReview(t *testing.T) {
	for name, drafted := range map[string]bool{"first recording": false, "recording again": true} {
		t.Run(name, func(t *testing.T) {
			deadline := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
			repo := timedRepository(deadline, "Q1", "Q2")
			transcriber := NewFakeTranscriber()
			h := followUpHarness(t, repo, &followUpDecider{}, 0, withTranscriber(transcriber))
			var late atomic.Bool
			h.engine.now = func() time.Time {
				if late.Load() {
					return deadline.Add(time.Minute)
				}
				return time.Now()
			}
			c, _, turn := h.connect()
			c.listen("played-1", turn.Position)
			var base int32
			if drafted {
				c.send(TypeAnswerAudio, "a0", recorded(1, "", 0))
				base = c.draft("a0").Take
			}

			late.Store(true)
			repo.mu.Lock()
			past := time.Now().Add(-time.Second)
			repo.deadline = &past
			repo.mu.Unlock()
			transcriber.SetText("my last words")
			c.send(TypeAnswerAudio, "a1", recorded(1, "replace", base))
			c.expectState(StateProcessing)
			var accepted AnswerAccepted
			c.expect(TypeAnswerAccepted, &accepted)
			if accepted.Transcript == nil || *accepted.Transcript != "my last words" || accepted.AnsweredCount != 1 {
				t.Fatalf("accepted = %+v", accepted)
			}
			c.expectState(StateTransitioning)
			c.expect(TypeSessionSync, nil)
			var completed SessionCompleted
			c.expect(TypeSessionCompleted, &completed)
			if completed.EndReason == nil || *completed.EndReason != string(domain.EndTimedOut) {
				t.Fatalf("completed = %+v", completed)
			}
			c.expectClose(websocket.CloseNormalClosure)
		})
	}
}

// The recording is applied once it is a draft, so a resend of it is only acknowledged. When storing it as
// the answer then fails, the room needs the draft to confirm.
func TestLateRecordingThatCannotBeStoredReturnsTheDraft(t *testing.T) {
	deadline := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	repo := timedRepository(deadline, "Q1", "Q2")
	transcriber := NewFakeTranscriber()
	h := followUpHarness(t, repo, &followUpDecider{}, 0, withTranscriber(transcriber))
	var late atomic.Bool
	h.engine.now = func() time.Time {
		if late.Load() {
			return deadline.Add(time.Minute)
		}
		return time.Now()
	}
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)

	late.Store(true)
	repo.mu.Lock()
	past := time.Now().Add(-time.Second)
	repo.deadline = &past
	repo.confirmErr = errors.New("connection reset")
	repo.mu.Unlock()
	transcriber.SetText("my last words")
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.expectState(StateProcessing)
	var draft AnswerDraft
	if msg := c.expect(TypeAnswerDraft, &draft); msg.ReplyTo != "a1" || draft.Transcript != "my last words" || draft.Take != 1 {
		t.Fatalf("draft = %s %+v", msg.ReplyTo, draft)
	}
	c.expectError(string(apperror.CodeInternal))
	c.expectState(StateListening)

	c.send(TypeAnswerConfirm, "c1", AnswerConfirm{Position: 1, Take: 1})
	c.expectState(StateProcessing)
	var accepted AnswerAccepted
	c.expect(TypeAnswerAccepted, &accepted)
	if accepted.Transcript == nil || *accepted.Transcript != "my last words" || accepted.AnsweredCount != 1 {
		t.Fatalf("accepted = %+v", accepted)
	}
}

// Confirming a spoken answer runs the next turn (follow-up, signal, delivery, synthesis) in the same work
// context, so it must get at least the budget of a typed answer, not the bare 30 s persist time (AIE-11).
func TestConfirmGetsTheTurnBudget(t *testing.T) {
	h, c, transcriber, sessions := reviewing(t)
	transcriber.SetText("I build payment APIs.")
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.draft("a1")
	c.confirm("c1", 1, 1)
	sessions.mu.Lock()
	got := sessions.confirmBudget
	sessions.mu.Unlock()
	if want := h.engine.turnTimeout() - 5*time.Second; got < want || got <= persistTimeout {
		t.Fatalf("ConfirmDraft budget = %s, want about %s (more than %s)", got, h.engine.turnTimeout(), persistTimeout)
	}
}

// The window closed just as the late answer was confirmed: the session still ends on the stored draft
// instead of failing with APPLICATION_NOT_ELIGIBLE.
func TestAnswerRefusedByTheClosedWindowEndsTheSessionWithTheDraft(t *testing.T) {
	deadline := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	repo := timedRepository(deadline, "Q1", "Q2")
	transcriber := NewFakeTranscriber()
	h := followUpHarness(t, repo, &followUpDecider{}, 0, withTranscriber(transcriber))
	var late atomic.Bool
	h.engine.now = func() time.Time {
		if late.Load() {
			return deadline.Add(time.Minute)
		}
		return time.Now()
	}
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)

	late.Store(true)
	repo.mu.Lock()
	past := time.Now().Add(-time.Second)
	repo.deadline = &past
	repo.confirmErr = domain.ErrApplicationNotEligible
	repo.mu.Unlock()
	transcriber.SetText("my last words")
	c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
	c.expectState(StateProcessing)
	var completed SessionCompleted
	for completed.EndReason == nil {
		msg := c.next()
		if msg.Type == TypeError {
			t.Fatalf("the socket reported an error instead of ending: %s", msg.Data)
		}
		if msg.Type == TypeSessionCompleted {
			if err := json.Unmarshal(msg.Data, &completed); err != nil {
				t.Fatal(err)
			}
		}
	}
	if *completed.EndReason != string(domain.EndTimedOut) {
		t.Fatalf("completed = %+v", completed)
	}
	if turns := repo.storedTurns(); len(turns) != 1 || turns[0].Answer != "my last words" {
		t.Fatalf("stored turns = %+v", turns)
	}
}
