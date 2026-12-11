//go:build integration

package tests

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/runtime"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

func connectLive(t *testing.T, stack *liveStack, candidate, interview uuid.UUID) *liveClient {
	t.Helper()
	c, _, err := stack.dial(t, candidate, interview)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestLiveReconnectWhileRecordingSendingAndConfirming(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	settings := service.Settings{QuestionLimit: 2}
	stack := newLiveStack(t, pool, settings)
	candidate := s.user("candidate")
	s.wallet(candidate, 20)
	profile, _ := s.confirmedProfile(candidate, 2)
	session, _, err := stack.svc.Create(ctx, candidate, "candidate", practiceInput(profile))
	if err != nil {
		t.Fatal(err)
	}
	c := connectLive(t, stack, candidate, session.ID)
	c.expect(runtime.TypeSessionSync, nil)
	var first runtime.InterviewerTurn
	c.expect(runtime.TypeInterviewerTurn, &first)
	c.send(runtime.TypeTurnPlayed, "played", runtime.TurnPlayed{Position: 1})
	c.expectState(runtime.StateListening)

	// Only a partial upload was sent. Nothing in the database claims that it was received.
	webm := []byte{0x1A, 0x45, 0xDF, 0xA3}
	c.send(runtime.TypeAnswerAudio, "audio", runtime.AnswerAudio{Position: 1, MimeType: "audio/webm", Audio: webm})
	c.send(runtime.TypePing, "", struct{}{})
	c.expect(runtime.TypePong, nil)
	_ = c.ws.NetConn().Close()

	c = connectLive(t, stack, candidate, session.ID)
	var sync runtime.SessionSync
	c.expect(runtime.TypeSessionSync, &sync)
	var restored runtime.InterviewerTurn
	c.expect(runtime.TypeInterviewerTurn, &restored)
	if !sync.RestoredQuestion || sync.AnsweredCount != 0 || restored.Position != first.Position || restored.Text != first.Text {
		t.Fatalf("restored question: %+v, %q", sync, restored.Text)
	}
	c.send(runtime.TypeTurnPlayed, "played-again", runtime.TurnPlayed{Position: 1})
	c.expectState(runtime.StateListening)

	// The same command can be resent in full. Disconnect while its transcription is being processed.
	c.send(runtime.TypeAnswerAudio, "audio", runtime.AnswerAudio{Position: 1, Final: true, MimeType: "audio/webm", Audio: webm})
	c.expectState(runtime.StateProcessing)
	_ = c.ws.NetConn().Close()

	c = connectLive(t, stack, candidate, session.ID)
	c.expect(runtime.TypeSessionSync, &sync)
	c.expect(runtime.TypeInterviewerTurn, &restored)
	var draft runtime.AnswerDraft
	c.expect(runtime.TypeAnswerDraft, &draft)
	if sync.AnsweredCount != 0 || draft.Position != 1 || draft.Take != 1 || draft.Transcript != runtime.FakeTranscript {
		t.Fatalf("restored draft: %+v, %+v", sync, draft)
	}
	c.send(runtime.TypeTurnPlayed, "played-draft", runtime.TurnPlayed{Position: 1})
	c.expectState(runtime.StateListening)
	confirm := runtime.AnswerConfirm{Position: 1, Take: draft.Take}
	c.send(runtime.TypeAnswerConfirm, "confirm", confirm)
	c.expectState(runtime.StateProcessing)
	_ = c.ws.NetConn().Close()

	// Even if the client missed the acknowledgment, sync shows the stored answer and opens Q2.
	c = connectLive(t, stack, candidate, session.ID)
	c.expect(runtime.TypeSessionSync, &sync)
	c.expect(runtime.TypeInterviewerTurn, &restored)
	if sync.AnsweredCount != 1 || restored.Position != 2 {
		t.Fatalf("confirmation status: %+v, position=%d", sync, restored.Position)
	}
	_ = c.ws.NetConn().Close()

	// Lose all remembered command IDs to prove the duplicate guard is durable.
	restarted := newLiveStack(t, pool, settings)
	c = connectLive(t, restarted, candidate, session.ID)
	c.expect(runtime.TypeSessionSync, &sync)
	c.expect(runtime.TypeInterviewerTurn, &restored)
	c.send(runtime.TypeAnswerConfirm, "confirm", confirm)
	var accepted runtime.AnswerAccepted
	c.expect(runtime.TypeAnswerAccepted, &accepted)
	if !accepted.Duplicate || accepted.AnsweredCount != 1 {
		t.Fatalf("replay: %+v", accepted)
	}
	if turns := s.liveTurns(session.ID); len(turns) != 1 || turns[0].answer != draft.Transcript {
		t.Fatalf("stored turns = %+v", turns)
	}
}

func TestLiveReconnectToFollowUpAfterTimeLimit(t *testing.T) {
	for _, scenario := range []struct {
		name        string
		saveDraft   bool
		wantedCount int32
	}{
		{name: "only local recording", wantedCount: 1},
		{name: "stored draft", saveDraft: true, wantedCount: 2},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			ctx, pool := openPool(t)
			s := newSeed(t, ctx, pool)
			stack := newLiveStack(t, pool, service.Settings{QuestionLimit: 3, FollowUpLimit: 1})
			decider := &recordingDecider{}
			stack.svc.SetFollowUpDecider(decider)
			limit := int32(1)
			candidate, _, interview := s.timedRecruitment(stack.svc, &limit)
			c := connectLive(t, stack, candidate, interview)
			c.expect(runtime.TypeSessionSync, nil)
			c.expect(runtime.TypeInterviewerTurn, nil)
			c.answer(1, "answer-core", false)
			c.expectState(runtime.StateInterviewerSpeaking)
			var followUp runtime.InterviewerTurn
			c.expect(runtime.TypeInterviewerTurn, &followUp)
			if followUp.Kind != "follow_up" {
				t.Fatalf("want follow-up, got %s", followUp.Kind)
			}
			if scenario.saveDraft {
				c.send(runtime.TypeTurnPlayed, "played-follow-up", runtime.TurnPlayed{Position: 2})
				c.expectState(runtime.StateListening)
				c.send(runtime.TypeAnswerAudio, "audio", runtime.AnswerAudio{
					Position: 2, Final: true, MimeType: "audio/webm", Audio: []byte{0x1A, 0x45, 0xDF, 0xA3},
				})
				c.expectState(runtime.StateProcessing)
				c.expect(runtime.TypeAnswerDraft, nil)
				c.expectState(runtime.StateListening)
			}
			_ = c.ws.NetConn().Close()
			s.askedAgo(interview, 2*time.Minute)

			c = connectLive(t, stack, candidate, interview)
			var sync runtime.SessionSync
			c.expect(runtime.TypeSessionSync, &sync)
			var completed runtime.SessionCompleted
			c.expect(runtime.TypeSessionCompleted, &completed)
			c.expectClose(websocket.CloseNormalClosure)
			if sync.State != runtime.StateCompleted || sync.AnsweredCount != scenario.wantedCount ||
				sync.Position != nil || completed.EndReason == nil || *completed.EndReason != string(domain.EndTimedOut) {
				t.Fatalf("after deadline: %+v, %+v", sync, completed)
			}
			if len(decider.seen()) != 1 {
				t.Fatalf("decided %d times", len(decider.seen()))
			}
			if n := s.count("SELECT count(*) FROM public.interview_questions WHERE interview_id = $1 AND follow_up_text IS NOT NULL", interview); n != 0 {
				t.Fatalf("%d open follow-ups after timeout", n)
			}
		})
	}
}
