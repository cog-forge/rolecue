package runtime

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/gorilla/websocket"
)

// skip passes the open question and returns the acknowledgement.
func (c *client) skip(id string, position int32) AnswerAccepted {
	c.t.Helper()
	c.send(TypeAnswerSkip, id, AnswerSkip{Position: position})
	c.expectState(StateProcessing)
	var accepted AnswerAccepted
	c.expect(TypeAnswerAccepted, &accepted)
	return accepted
}

func TestSkipMovesOnWithoutAFollowUp(t *testing.T) {
	repo := newMemoryRepository("Tell me about yourself.", "Why this role?")
	decider := &followUpDecider{}
	h := followUpHarness(t, repo, decider, 1)
	c, _, _ := h.connect()
	c.listen("played-1", 1)

	accepted := c.skip("s1", 1)
	if !accepted.Skipped || accepted.Duplicate || accepted.AnsweredCount != 1 || accepted.Transcript != nil {
		t.Fatalf("accepted = %+v", accepted)
	}
	if turn := c.nextQuestion(); turn.Kind != "core" || turn.Position != 2 {
		t.Fatalf("next = %+v", turn)
	}
	turns := repo.storedTurns()
	if len(turns) != 1 || !turns[0].Skipped || turns[0].Answer != "" || decider.count() != 0 {
		t.Fatalf("turns = %+v, decisions = %d", turns, decider.count())
	}

	// Sent again after a reconnect: acknowledged, nothing stored twice.
	c.send(TypeAnswerSkip, "s2", AnswerSkip{Position: 1})
	var again AnswerAccepted
	c.expect(TypeAnswerAccepted, &again)
	if !again.Duplicate || len(repo.storedTurns()) != 1 {
		t.Fatalf("again = %+v", again)
	}
}

func TestSkippingAFollowUpEndsTheFollowUps(t *testing.T) {
	repo := newMemoryRepository("Tell me about yourself.", "Why this role?")
	decider := &followUpDecider{}
	h := followUpHarness(t, repo, decider, 2)
	c, _, _ := h.connect()
	followUp, _ := c.answer(1, "apis")
	if followUp.Kind != "follow_up" {
		t.Fatalf("turn = %+v", followUp)
	}
	c.listen("played-follow-up", followUp.Position)

	c.skip("s1", followUp.Position)
	if turn := c.nextQuestion(); turn.Kind != "core" || turn.QuestionNumber != 2 {
		t.Fatalf("next = %+v", turn)
	}
	turns := repo.storedTurns()
	if len(turns) != 2 || turns[0].Skipped || !turns[1].Skipped || decider.count() != 1 {
		t.Fatalf("turns = %+v, decisions = %d", turns, decider.count())
	}
}

func TestSkippingTheLastQuestionCompletesTheSession(t *testing.T) {
	repo := newMemoryRepository("Tell me about yourself.")
	h := followUpHarness(t, repo, nil, 1)
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.skip("s1", 1)
	c.expectState(StateTransitioning)
	c.expectState(StateCompleted)
	c.expect(TypeSessionCompleted, nil)
	c.expectClose(websocket.CloseNormalClosure)
}

func TestSkipNeedsTheCandidatesTurn(t *testing.T) {
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?"))
	c, _, _ := h.connect()
	c.send(TypeAnswerSkip, "s1", AnswerSkip{Position: 1})
	c.expectError(CodeInvalidState)
}

func TestSkipDropsAHalfSentRecording(t *testing.T) {
	_, c, transcriber, sessions := reviewing(t)
	c.send(TypeAnswerAudio, "a1", AnswerAudio{Position: 1, MimeType: "audio/webm", Audio: webm("speech")})
	c.skip("s1", 1)
	c.nextQuestion()
	if len(transcriber.Calls()) != 0 {
		t.Fatalf("transcribed %d recordings", len(transcriber.Calls()))
	}
	if skipped := sessions.skippedPositions(); !slices.Equal(skipped, []int32{1}) {
		t.Fatalf("skipped = %v", skipped)
	}
}

func TestTranscriptionFailureMarksTheCoreQuestion(t *testing.T) {
	for _, tc := range []struct {
		name   string
		err    error
		length time.Duration
		code   string
		marked []int32
	}{
		{name: "provider failure", err: errors.New("down"), code: CodeSTTFailed, marked: []int32{1}},
		{name: "no speech", err: ErrNoSpeech, code: CodeSTTNoSpeech, marked: []int32{1}},
		{name: "unsupported audio", err: ErrUnsupportedAudio, code: CodeAudioFormatUnsupported, marked: []int32{1}},
		{name: "too long", length: 4 * time.Minute, code: CodeAnswerTooLong},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, c, transcriber, sessions := reviewing(t)
			transcriber.SetError(tc.err)
			transcriber.SetDuration(tc.length)
			c.send(TypeAnswerAudio, "a1", recorded(1, "", 0))
			c.expectState(StateProcessing)
			c.expectError(tc.code)
			c.expectState(StateListening)
			if marked := sessions.sttFailures(); !slices.Equal(marked, tc.marked) {
				t.Fatalf("marked = %v, want %v", marked, tc.marked)
			}
		})
	}
}

func TestTranscriptionFailureOnAFollowUpIsNotMarked(t *testing.T) {
	repo := newMemoryRepository("Tell me about yourself.", "Why this role?")
	transcriber := NewFakeTranscriber()
	h := followUpHarness(t, repo, &followUpDecider{}, 1, withTranscriber(transcriber))
	c, _, _ := h.connect()
	followUp, _ := c.answer(1, "apis")
	c.listen("played-follow-up", followUp.Position)
	transcriber.SetError(ErrNoSpeech)
	c.send(TypeAnswerAudio, "a1", recorded(followUp.Position, "", 0))
	c.expectState(StateProcessing)
	c.expectError(CodeSTTNoSpeech)
	c.expectState(StateListening)
	if marked := repo.sttFailures(); len(marked) != 0 {
		t.Fatalf("marked = %v", marked)
	}
}
