//go:build integration

package tests

import (
	"context"
	"testing"
	"time"

	apprepository "github.com/cog-forge/rolecue/api/internal/features/application/repository"
	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// The interview time limit (migration 000043) against the real database: the posting's interview_duration
// is the limit of its recruitment sessions, the clock starts at the first delivered question, and a session
// out of time ends with reason timed_out through the one end path.

// timedRecruitment starts the recruitment session of a new Application on a posting whose interview
// duration is limitMinutes (nil: none).
func (s *seed) timedRecruitment(svc *service.Service, limitMinutes *int32) (candidate, application, interview uuid.UUID) {
	s.t.Helper()
	candidate = s.user("candidate")
	_, posting, _ := s.openPosting(slotOf(3), 4)
	s.exec(`UPDATE public.job_postings SET interview_duration = $2 WHERE id = $1`, posting, limitMinutes)
	application = s.eligibleApplication(posting, candidate)
	session, _, err := svc.Create(s.ctx, candidate, "candidate", recruitmentInput(application))
	if err != nil {
		s.t.Fatal(err)
	}
	return candidate, application, session.ID
}

// askedAgo moves the delivery of every asked question of a session back, as if the first question had been
// asked `ago` before the database clock.
func (s *seed) askedAgo(interviewID uuid.UUID, ago time.Duration) {
	s.t.Helper()
	s.exec(`UPDATE public.interview_questions SET asked_at = now() - $2::interval WHERE interview_id = $1 AND asked_at IS NOT NULL`, interviewID, ago)
}

// endTimedOutAll runs the time-limit pass until nothing is left to end, since other sessions of the
// database may fill the first batches.
func endTimedOutAll(t *testing.T, ctx context.Context, svc *service.Service, now time.Time) {
	t.Helper()
	for range 50 {
		ended, err := svc.EndTimedOut(ctx, now)
		if err != nil {
			t.Fatalf("EndTimedOut: %v", err)
		}
		if ended == 0 {
			return
		}
	}
	t.Fatal("the time-limit pass never settled")
}

func TestTimeLimitReadModelStartsWithTheFirstQuestion(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := lifecycleService(t, pool, 2)
	limit := int32(1)
	candidate, _, interview := s.timedRecruitment(svc, &limit)

	// Peeking (the live engine before its greeting) does not start the clock.
	if _, err := svc.Peek(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	before, err := svc.Get(ctx, candidate, "candidate", interview)
	if err != nil {
		t.Fatal(err)
	}
	if before.TimeLimitMinutes == nil || *before.TimeLimitMinutes != 1 || before.Deadline != nil {
		t.Fatalf("before the first question: limit=%v deadline=%v, want 1 and none", before.TimeLimitMinutes, before.Deadline)
	}
	delivery, err := svc.Deliver(ctx, candidate, "candidate", interview)
	if err != nil {
		t.Fatal(err)
	}
	if delivery.Question == nil || delivery.Deadline == nil || !delivery.Deadline.Equal(delivery.Question.AskedAt.Add(time.Minute)) {
		t.Fatalf("first delivery deadline = %v, asked at %+v", delivery.Deadline, delivery.Question)
	}
	after, err := svc.Get(ctx, candidate, "candidate", interview)
	if err != nil {
		t.Fatal(err)
	}
	if after.Deadline == nil || !after.Deadline.Equal(*delivery.Deadline) {
		t.Fatalf("read model deadline = %v, want %v", after.Deadline, delivery.Deadline)
	}

	// A posting without a duration ends with its interview window; a practice session has no limit.
	noLimitCandidate, _, noLimit := s.timedRecruitment(svc, nil)
	if _, err := svc.Deliver(ctx, noLimitCandidate, "candidate", noLimit); err != nil {
		t.Fatal(err)
	}
	if got, err := svc.Get(ctx, noLimitCandidate, "candidate", noLimit); err != nil || got.TimeLimitMinutes != nil || got.Deadline == nil || got.Deadline.Before(time.Now().Add(23*time.Hour)) {
		t.Fatalf("no duration: %+v err=%v", got, err)
	}
	practiceCandidate := s.user("candidate")
	s.wallet(practiceCandidate, 20)
	profile, _ := s.confirmedProfile(practiceCandidate, 2)
	practice, _, err := svc.Create(ctx, practiceCandidate, "candidate", practiceInput(profile))
	if err != nil {
		t.Fatal(err)
	}
	if practice.TimeLimitMinutes != nil || practice.Deadline != nil {
		t.Fatalf("practice limit=%v deadline=%v", practice.TimeLimitMinutes, practice.Deadline)
	}
}

// The answer in progress at the deadline is stored; the next turn boundary ends the session as timed_out,
// moves the Application on like any completion and evaluates what was answered.
func TestTimeUpEndsAtTheNextTurnBoundary(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, evaluator := lifecycleService(t, pool, 3)
	limit := int32(1)
	candidate, application, interview := s.timedRecruitment(svc, &limit)
	if _, err := svc.Deliver(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	s.askedAgo(interview, 2*time.Minute)

	// REST and the socket share the rule: the answer is stored, then the session ends with no next question.
	after, err := svc.AppendTurn(ctx, candidate, "candidate", interview, 1, "an answer given after the deadline")
	if err != nil {
		t.Fatalf("the answer in progress must be stored: %v", err)
	}
	if after.CompletedAt == nil || after.CurrentQuestion != nil {
		t.Fatalf("after the late answer: %+v, want the session ended with no next question", after)
	}
	completedAt, reason := s.ended(interview)
	if completedAt == nil || reason == nil || *reason != string(domain.EndTimedOut) {
		t.Fatalf("completed_at=%v reason=%v, want timed_out", completedAt, reason)
	}
	if got := s.applicationStatus(application); got != "interviewed" {
		t.Fatalf("application status = %s, want interviewed", got)
	}
	if rows := s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1`, interview); rows != 1 {
		t.Fatalf("%d stored turns, want the one answer", rows)
	}
	waitEvaluation(t, evaluator, interview)

	// A reconnect gets no new question and the Candidate cannot resume.
	_, err = svc.Deliver(ctx, candidate, "candidate", interview)
	assertCode(t, err, apperror.CodeInterviewCompleted)
	_, err = svc.Resume(ctx, candidate, "candidate", interview)
	assertCode(t, err, apperror.CodeInterviewCompleted)
	noMoreEvaluations(t, evaluator, interview)
}

// A Candidate who comes back over REST after the deadline cannot resume.
func TestResumeAfterTheDeadlineEndsTheSession(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, evaluator := lifecycleService(t, pool, 3)
	limit := int32(1)
	candidate, _, interview := s.timedRecruitment(svc, &limit)
	if _, err := svc.Deliver(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	s.askedAgo(interview, 2*time.Minute)
	_, err := svc.Resume(ctx, candidate, "candidate", interview)
	assertCode(t, err, apperror.CodeInterviewCompleted)
	if _, reason := s.ended(interview); reason == nil || *reason != string(domain.EndTimedOut) {
		t.Fatalf("reason = %v, want timed_out", reason)
	}
	waitEvaluation(t, evaluator, interview)
}

// The safety net ends only sessions past deadline + grace, once.
func TestEndTimedOutEndsDroppedSessionsPastTheGrace(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, evaluator := lifecycleService(t, pool, 3)
	limit := int32(1)
	dropCandidate, _, dropped := s.timedRecruitment(svc, &limit)
	graceCandidate, _, inGrace := s.timedRecruitment(svc, &limit)
	for _, c := range []struct{ candidate, id uuid.UUID }{{dropCandidate, dropped}, {graceCandidate, inGrace}} {
		if _, err := svc.Deliver(ctx, c.candidate, "candidate", c.id); err != nil {
			t.Fatal(err)
		}
	}
	// Deadline 10 minutes ago (past the 5-minute grace) and 2 minutes ago (inside it).
	s.askedAgo(dropped, 11*time.Minute)
	s.askedAgo(inGrace, 3*time.Minute)

	endTimedOutAll(t, ctx, svc, s.dbNow())
	completedAt, reason := s.ended(dropped)
	if completedAt == nil || reason == nil || *reason != string(domain.EndTimedOut) {
		t.Fatalf("dropped session: completed_at=%v reason=%v, want timed_out", completedAt, reason)
	}
	waitEvaluation(t, evaluator, dropped)
	if completedAt, _ := s.ended(inGrace); completedAt != nil {
		t.Fatal("a session inside the answer grace must be left to finish its answer")
	}

	first, _ := s.ended(dropped)
	endTimedOutAll(t, ctx, svc, s.dbNow())
	second, _ := s.ended(dropped)
	if !first.Equal(*second) {
		t.Fatal("a repeated pass changed the ending")
	}
	noMoreEvaluations(t, evaluator, dropped)
}

// The window closed on a dropped session: with an answer stored it is left to this pass, which evaluates it;
// with nothing answered it is left to the expiry pass.
func TestEndTimedOutClosesAnsweredSessionsOnceTheWindowClosed(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, evaluator := lifecycleService(t, pool, 3)
	answeredCandidate, answeredApp, answered := s.timedRecruitment(svc, nil)
	_, silentApp, silent := s.timedRecruitment(svc, nil)
	if _, err := svc.AppendTurn(ctx, answeredCandidate, "candidate", answered, 1, "stored before the window closed"); err != nil {
		t.Fatal(err)
	}
	s.setDeadlineInPast(answeredApp)
	s.setDeadlineInPast(silentApp)

	// The expiry pass runs first and must leave the answered session alone.
	// Passes are serialised across test packages, so repeat until this one had its turn.
	for range 50 {
		if _, err := apprepository.NewRepository(pool).AutoRejectExpiredIDs(ctx, time.Time{}); err != nil {
			t.Fatal(err)
		}
		if s.applicationStatus(silentApp) == "rejected" {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if got := s.applicationStatus(answeredApp); got != "interview_eligible" {
		t.Fatalf("answered application = %s after expiry, want it left to the interview job", got)
	}
	if got := s.applicationStatus(silentApp); got != "rejected" {
		t.Fatalf("unanswered application = %s after expiry, want rejected", got)
	}

	endTimedOutAll(t, ctx, svc, s.dbNow())
	if completedAt, reason := s.ended(answered); completedAt == nil || reason == nil || *reason != string(domain.EndTimedOut) {
		t.Fatalf("answered session: completed_at=%v reason=%v, want timed_out", completedAt, reason)
	}
	if got := s.applicationStatus(answeredApp); got != "interviewed" {
		t.Fatalf("answered application = %s, want interviewed", got)
	}
	waitEvaluation(t, evaluator, answered)
	if completedAt, _ := s.ended(silent); completedAt != nil {
		t.Fatal("a session with nothing answered was ended")
	}
}
