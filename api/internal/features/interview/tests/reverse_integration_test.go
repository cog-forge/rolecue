//go:build integration

package tests

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	kd "github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// The reverse-question phase (KAN-416) against the real database, with the knowledge answerer faked.

type fakeAnswerer struct {
	mu          sync.Mutex
	calls       int
	hasDocs     bool
	practiceFor string
}

func (a *fakeAnswerer) AnswerRecruitment(_ context.Context, _, _ uuid.UUID, q string) kd.Answer {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.calls++
	return kd.Answer{Text: "The team ships weekly.", Source: kd.SourceGrounded, Citations: []uuid.UUID{uuid.New()}}
}

func (a *fakeAnswerer) AnswerPractice(_ context.Context, _ uuid.UUID, roleTitle, q string) kd.Answer {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.calls++
	a.practiceFor = roleTitle
	return kd.Answer{Text: "Teams like this usually review every change.", Source: kd.SourceGeneral}
}

func (a *fakeAnswerer) HasPostingDocuments(context.Context, uuid.UUID) (bool, error) {
	return a.hasDocs, nil
}

func reverseService(t *testing.T, s *seed, hasDocs bool) (*service.Service, *fakeAnswerer) {
	t.Helper()
	svc, _ := lifecycleService(t, s.pool, 2)
	answerer := &fakeAnswerer{hasDocs: hasDocs}
	svc.SetReverse(answerer, 2)
	return svc, answerer
}

// answeredPractice is a practice session whose two core questions are answered.
func (s *seed) answeredPractice(svc *service.Service) (candidate, interview uuid.UUID) {
	s.t.Helper()
	candidate = s.user("candidate")
	s.wallet(candidate, 20)
	profile, _ := s.confirmedProfile(candidate, 2)
	session, _, err := svc.Create(s.ctx, candidate, "candidate", practiceInput(profile))
	if err != nil {
		s.t.Fatal(err)
	}
	s.answerAll(svc, candidate, session.ID)
	return candidate, session.ID
}

func (s *seed) answerAll(svc *service.Service, candidate, interview uuid.UUID) {
	s.t.Helper()
	session, err := svc.Get(s.ctx, candidate, "candidate", interview)
	if err != nil {
		s.t.Fatal(err)
	}
	for position := int32(1); position <= session.QuestionCount; position++ {
		if _, err := svc.AppendTurn(s.ctx, candidate, "candidate", interview, position, "answer"); err != nil {
			s.t.Fatal(err)
		}
	}
}

func TestReverse_PracticeInviteAfterTheLastAnswer(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, answerer := reverseService(t, s, false)
	candidate, interview := s.answeredPractice(svc)

	turn, err := svc.ReverseTurn(ctx, candidate, "candidate", interview)
	if err != nil || turn == nil {
		t.Fatalf("turn %+v, %v", turn, err)
	}
	if turn.Text != domain.ReverseInvite || turn.Position != 3 || turn.Index != 1 || turn.Limit != 2 || turn.Final {
		t.Fatalf("invite = %+v", turn)
	}
	if again, _ := svc.ReverseTurn(ctx, candidate, "candidate", interview); again.Text != turn.Text || answerer.calls != 0 {
		t.Fatalf("a repeated read changed the turn or called the model: %+v, calls %d", again, answerer.calls)
	}
	if completedAt, _ := s.ended(interview); completedAt != nil {
		t.Fatal("the session completed instead of inviting questions")
	}
}

func TestReverse_RecruitmentWithoutDocumentsHasNoPhase(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := reverseService(t, s, false)
	candidate, _, interview := s.timedRecruitment(svc, nil)
	s.answerAll(svc, candidate, interview)
	if turn, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); err != nil || turn != nil {
		t.Fatalf("turn %+v, %v", turn, err)
	}
}

func TestReverse_AskReplyOnceAndFinish(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, answerer := reverseService(t, s, false)
	candidate, interview := s.answeredPractice(svc)
	turnsBefore := s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1`, interview)
	if _, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}

	if dup, err := svc.AskReverse(ctx, candidate, "candidate", interview, 3, " What does the team do? "); err != nil || dup {
		t.Fatalf("ask: dup %v, %v", dup, err)
	}
	if dup, err := svc.AskReverse(ctx, candidate, "candidate", interview, 3, "What does the team do?"); err != nil || !dup {
		t.Fatalf("resent ask: dup %v, %v", dup, err)
	}
	turn, err := svc.ReverseTurn(ctx, candidate, "candidate", interview)
	if err != nil || turn.Text != "Teams like this usually review every change. Anything else?" || turn.Position != 4 || turn.Index != 2 || turn.Final {
		t.Fatalf("reply turn %+v, %v", turn, err)
	}
	if again, _ := svc.ReverseTurn(ctx, candidate, "candidate", interview); again.Text != turn.Text || answerer.calls != 1 {
		t.Fatalf("the reply was chosen again: calls %d", answerer.calls)
	}
	if answerer.practiceFor == "" {
		t.Fatal("practice answer got no role title")
	}

	if _, err := svc.AskReverse(ctx, candidate, "candidate", interview, 4, "How do reviews work?"); err != nil {
		t.Fatal(err)
	}
	last, err := svc.ReverseTurn(ctx, candidate, "candidate", interview)
	if err != nil || !last.Final || strings.Contains(last.Text, domain.ReverseContinue) || last.Position != 5 {
		t.Fatalf("last turn %+v, %v", last, err)
	}
	if _, err := svc.AskReverse(ctx, candidate, "candidate", interview, 5, "One more?"); !apperror.IsCode(err, apperror.CodeInterviewTurnConflict) {
		t.Fatalf("a third question was accepted: %v", err)
	}

	// Never graded: no answer row, no change to the answered count.
	if got := s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1`, interview); got != turnsBefore {
		t.Fatalf("conversation turns %d -> %d", turnsBefore, got)
	}
	if s.count(`SELECT count(*) FROM public.interview_reverse_exchanges WHERE interview_id = $1 AND reply IS NOT NULL`, interview) != 2 {
		t.Fatal("exchanges not stored with their replies")
	}
	done, err := svc.Complete(ctx, candidate, "candidate", interview)
	if err != nil || done.EndReason == nil || *done.EndReason != domain.EndCompleted {
		t.Fatalf("completion %+v, %v", done, err)
	}
}

func TestReverse_InvalidQuestions(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := reverseService(t, s, false)
	candidate, interview := s.answeredPractice(svc)
	if _, err := svc.AskReverse(ctx, candidate, "candidate", interview, 3, "Too early?"); !apperror.IsCode(err, apperror.CodeInterviewTurnConflict) {
		t.Fatalf("a question before the invite: %v", err)
	}
	if _, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AskReverse(ctx, candidate, "candidate", interview, 3, "   "); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("empty: %v", err)
	}
	if _, err := svc.AskReverse(ctx, candidate, "candidate", interview, 7, "Wrong position?"); !apperror.IsCode(err, apperror.CodeInterviewTurnConflict) {
		t.Fatalf("wrong position: %v", err)
	}
	other := s.user("candidate")
	if _, err := svc.AskReverse(ctx, other, "candidate", interview, 3, "Not mine?"); !apperror.IsCode(err, apperror.CodeInterviewNotFound) {
		t.Fatalf("another Candidate: %v", err)
	}
}

func TestReverse_DeadlineBeforeTheInviteEndsTimedOut(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := reverseService(t, s, true)
	limit := int32(1)
	candidate, _, interview := s.timedRecruitment(svc, &limit)
	if _, err := svc.Deliver(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	s.answerAll(svc, candidate, interview)
	s.askedAgo(interview, 2*time.Minute)
	if _, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); !apperror.IsCode(err, apperror.CodeInterviewCompleted) {
		t.Fatalf("err = %v", err)
	}
	if _, reason := s.ended(interview); reason == nil || *reason != string(domain.EndTimedOut) {
		t.Fatalf("reason = %v", reason)
	}
}

func TestReverse_DeadlineDuringThePhaseEndsCompleted(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := reverseService(t, s, true)
	limit := int32(1)
	candidate, _, interview := s.timedRecruitment(svc, &limit)
	if _, err := svc.Deliver(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	s.answerAll(svc, candidate, interview)
	if turn, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); err != nil || turn == nil {
		t.Fatalf("invite %+v, %v", turn, err)
	}
	s.askedAgo(interview, 2*time.Minute)
	// The next boundary (a reconnect) ends the session as completed: every core question was answered.
	if _, err := svc.Deliver(ctx, candidate, "candidate", interview); !apperror.IsCode(err, apperror.CodeInterviewCompleted) {
		t.Fatalf("deliver after the deadline: %v", err)
	}
	if _, reason := s.ended(interview); reason == nil || *reason != string(domain.EndCompleted) {
		t.Fatalf("reason = %v", reason)
	}
}

func TestReverse_TimedOutJobCompletesAnInvitedSession(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := reverseService(t, s, true)
	limit := int32(1)
	candidate, _, interview := s.timedRecruitment(svc, &limit)
	if _, err := svc.Deliver(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	s.answerAll(svc, candidate, interview)
	if _, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	s.askedAgo(interview, 10*time.Minute)
	endTimedOutAll(t, ctx, svc, s.dbNow())
	if _, reason := s.ended(interview); reason == nil || *reason != string(domain.EndCompleted) {
		t.Fatalf("reason = %v", reason)
	}
}

func TestReverse_LeaveDuringThePhaseCompletes(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := reverseService(t, s, false)
	candidate, interview := s.answeredPractice(svc)
	if _, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	done, err := svc.Complete(ctx, candidate, "candidate", interview)
	if err != nil || done.EndReason == nil || *done.EndReason != domain.EndCompleted {
		t.Fatalf("%+v, %v", done, err)
	}
	if turn, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); !apperror.IsCode(err, apperror.CodeInterviewCompleted) || turn != nil {
		t.Fatalf("a completed session still has a reverse turn: %+v, %v", turn, err)
	}
}

func TestReverse_PhaseOffByLimit(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := lifecycleService(t, s.pool, 2)
	svc.SetReverse(&fakeAnswerer{}, 0)
	candidate, interview := s.answeredPractice(svc)
	if turn, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); err != nil || turn != nil {
		t.Fatalf("turn %+v, %v", turn, err)
	}
}

func TestReverse_AbandonedInvitedSessionCompletes(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := reverseService(t, s, false)
	candidate, interview := s.answeredPractice(svc)
	if _, err := svc.ReverseTurn(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	s.idleSince(interview, 2*abandonTimeout)
	abandonAll(t, ctx, svc, s.dbNow())
	if _, reason := s.ended(interview); reason == nil || *reason != string(domain.EndCompleted) {
		t.Fatalf("reason = %v", reason)
	}
}
