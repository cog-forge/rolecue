//go:build integration

package tests

import (
	"errors"
	"fmt"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/runtime"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
)

// A deliberate skip (migration 000062, KAN-410) against the real database.

func TestSkipStoresASkippedTurn(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "half an answer", 0)

	session, err := f.repo.SkipTurn(ctx, f.candidate, f.interview, f.question, 1)
	if err != nil {
		t.Fatalf("SkipTurn: %v", err)
	}
	if session.AnsweredCount != 1 || session.AnsweredTurns != 1 {
		t.Fatalf("session = %+v", session)
	}
	if turn := (*session.Turns)[0]; !turn.Skipped || turn.Answer != "" {
		t.Fatalf("turn = %+v", turn)
	}
	turns, drafts := f.rows()
	skipped := f.s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1 AND skipped AND answer IS NULL`, f.interview)
	if turns != 1 || drafts != 0 || skipped != 1 {
		t.Fatalf("turns = %d, drafts = %d, skipped = %d", turns, drafts, skipped)
	}

	// A resend changes nothing; an answer for the skipped position is a conflict.
	if _, err := f.repo.SkipTurn(ctx, f.candidate, f.interview, f.question, 1); err != nil {
		t.Fatalf("repeated skip: %v", err)
	}
	if _, err := f.repo.AppendTurn(ctx, f.candidate, f.interview, f.question.Position, "late"); !errors.Is(err, domain.ErrTurnConflict) {
		t.Fatalf("answer after skip = %v", err)
	}
	if turns, _ := f.rows(); turns != 1 {
		t.Fatalf("turns = %d", turns)
	}
}

func TestSkippingEveryQuestionCompletesTheSession(t *testing.T) {
	ctx, f := newDraftFixture(t)
	for question := &f.question; question != nil; {
		if _, err := f.repo.SkipTurn(ctx, f.candidate, f.interview, *question, 1); err != nil {
			t.Fatal(err)
		}
		delivery, err := f.repo.Deliver(ctx, f.candidate, f.interview, "")
		if err != nil {
			t.Fatal(err)
		}
		question = delivery.Question
	}
	result, err := f.repo.End(ctx, domain.EndParams{CandidateID: f.candidate, ID: f.interview, Cause: domain.EndByCandidate})
	if err != nil {
		t.Fatal(err)
	}
	if reason := result.Session.EndReason; reason == nil || *reason != domain.EndCompleted {
		t.Fatalf("session = %+v", result.Session)
	}
}

func TestSkippingAFollowUpKeepsTheCoreAnswer(t *testing.T) {
	ctx, f := newDraftFixture(t)
	if _, err := f.repo.AppendTurn(ctx, f.candidate, f.interview, f.question.Position, "core answer"); err != nil {
		t.Fatal(err)
	}
	followUp, err := f.repo.SaveFollowUp(ctx, f.candidate, f.interview, "", domain.AskedQuestion{Position: 2, QuestionNumber: 1, Kind: domain.TurnFollowUp, Text: "Why?"})
	if err != nil {
		t.Fatal(err)
	}
	session, err := f.repo.SkipTurn(ctx, f.candidate, f.interview, *followUp.Question, 1)
	if err != nil {
		t.Fatalf("SkipTurn: %v", err)
	}
	turns := *session.Turns
	if len(turns) != 2 || turns[0].Skipped || turns[0].Answer != "core answer" || !turns[1].Skipped || session.AnsweredCount != 1 {
		t.Fatalf("turns = %+v", turns)
	}
	next, err := f.repo.Deliver(ctx, f.candidate, f.interview, "")
	if err != nil {
		t.Fatal(err)
	}
	if next.Question == nil || next.Question.Kind != domain.TurnCore || next.Question.QuestionNumber != 2 {
		t.Fatalf("next = %+v", next.Question)
	}
}

func TestSTTFailureMarksTheCoreQuestion(t *testing.T) {
	ctx, f := newDraftFixture(t)
	if err := f.repo.MarkSTTFailed(ctx, f.candidate, f.interview, 1); err != nil {
		t.Fatalf("MarkSTTFailed: %v", err)
	}
	if n := f.s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1 AND position = 1 AND stt_failed_at IS NOT NULL`, f.interview); n != 1 {
		t.Fatalf("marked = %d", n)
	}
	other := f.s.user("candidate")
	if err := f.repo.MarkSTTFailed(ctx, other, f.interview, 2); !errors.Is(err, domain.ErrInterviewNotFound) {
		t.Fatalf("another candidate = %v", err)
	}
}

// The whole path: the live socket, the engine, the service and the database (KAN-410).
func TestLiveSkipEndToEnd(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	stack := newLiveStack(t, pool, service.Settings{QuestionLimit: 2, FollowUpLimit: 1})
	decider := &recordingDecider{}
	stack.svc.SetFollowUpDecider(decider)
	candidate := s.user("candidate")
	s.wallet(candidate, 10)
	profile, _ := s.confirmedProfile(candidate, 4)
	started, _, err := stack.svc.Create(ctx, candidate, "candidate", domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profile})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	c, _, err := stack.dial(t, candidate, started.ID)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	c.expect(runtime.TypeSessionSync, nil)
	var turn runtime.InterviewerTurn
	c.expect(runtime.TypeInterviewerTurn, &turn)

	for position := int32(1); position <= 2; position++ {
		c.send(runtime.TypeTurnPlayed, fmt.Sprintf("played-%d", position), runtime.TurnPlayed{Position: position})
		c.expectState(runtime.StateListening)
		c.send(runtime.TypeAnswerSkip, fmt.Sprintf("skip-%d", position), runtime.AnswerSkip{Position: position})
		c.expectState(runtime.StateProcessing)
		var accepted runtime.AnswerAccepted
		c.expect(runtime.TypeAnswerAccepted, &accepted)
		if !accepted.Skipped || accepted.AnsweredCount != position {
			t.Fatalf("accepted = %+v", accepted)
		}
		c.expectState(runtime.StateTransitioning)
		if position == 1 {
			c.expectState(runtime.StateInterviewerSpeaking)
			c.expect(runtime.TypeInterviewerTurn, &turn)
			if turn.Position != 2 || turn.Kind != "core" {
				t.Fatalf("turn = %+v", turn)
			}
		}
	}
	c.expectState(runtime.StateCompleted)
	var completed runtime.SessionCompleted
	c.expect(runtime.TypeSessionCompleted, &completed)
	if completed.EndReason == nil || *completed.EndReason != "completed" {
		t.Fatalf("completed = %+v", completed)
	}
	if n := s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1 AND skipped AND answer IS NULL`, started.ID); n != 2 {
		t.Fatalf("skipped turns = %d", n)
	}
	if len(decider.seen()) != 0 {
		t.Fatalf("a skip was probed: %+v", decider.seen())
	}
}
