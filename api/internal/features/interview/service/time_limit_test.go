package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// timedSession is a running recruitment session with a limit of limitMinutes that ran out at deadline (nil
// limit: the posting sets none; nil deadline: no question was delivered yet).
func timedSession(limitMinutes *int32, deadline *time.Time) domain.Session {
	session := recruitmentSession()
	session.TimeLimitMinutes, session.Deadline = limitMinutes, deadline
	return session
}

func clockAt(svc *Service, now time.Time) { svc.now = func() time.Time { return now } }

func TestDeliverEndsARecruitmentSessionOnceItsTimeIsUp(t *testing.T) {
	deadline := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)
	limit := int32(30)
	practice := practiceSession()
	practice.TimeLimitMinutes, practice.Deadline = &limit, &deadline // never true in practice; the type decides
	ended := recruitmentSession()
	completedAt := deadline.Add(-time.Minute)
	ended.CompletedAt = &completedAt
	ended.TimeLimitMinutes, ended.Deadline = &limit, &deadline

	cases := []struct {
		name    string
		session domain.Session
		now     time.Time
		timeUp  bool
	}{
		{"posting without a limit", timedSession(nil, nil), deadline.Add(time.Hour), false},
		{"no question delivered yet", timedSession(&limit, nil), deadline.Add(time.Hour), false},
		{"before the deadline", timedSession(&limit, &deadline), deadline.Add(-time.Second), false},
		{"exactly at the deadline", timedSession(&limit, &deadline), deadline, true},
		{"after the deadline", timedSession(&limit, &deadline), deadline.Add(time.Minute), true},
		{"practice is never limited", practice, deadline.Add(time.Hour), false},
		{"already ended", ended, deadline.Add(time.Hour), false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			repo := &fakeRepository{getSession: c.session, completeSession: c.session, completeEnded: true}
			svc := newTestService(t, repo, Settings{})
			clockAt(svc, c.now)
			_, err := svc.Deliver(context.Background(), candidateID, candidateRole, sessionID)
			if !c.timeUp {
				if err != nil || repo.deliverCalls != 1 || repo.completeCalls != 0 {
					t.Fatalf("err=%v deliver=%d end=%d; want a normal delivery", err, repo.deliverCalls, repo.completeCalls)
				}
				return
			}
			assertCode(t, err, apperror.CodeInterviewCompleted)
			if repo.deliverCalls != 0 {
				t.Fatal("a session out of time was delivered another question")
			}
			if len(repo.endParams) != 1 || repo.endParams[0].Cause != domain.EndTimeLimit || repo.endParams[0].ID != sessionID ||
				repo.endParams[0].CandidateID != candidateID || repo.endParams[0].IdleBefore != nil {
				t.Fatalf("end params = %+v; want one EndTimeLimit end", repo.endParams)
			}
		})
	}
}

// The live engine stores an answer, then asks FollowUp: past the deadline no follow-up is decided (no LLM
// call) and the session ends; the answer stored before stays.
func TestFollowUpAfterTheDeadlineEndsWithoutAskingTheDecider(t *testing.T) {
	deadline := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)
	limit := int32(1)
	session := timedSession(&limit, &deadline)
	repo := &fakeRepository{
		getSession: session, completeSession: session, completeEnded: true, completeFirst: true,
		followUpPending: &domain.FollowUpContext{Position: 2, QuestionNumber: 1, Ordinal: 1, CoreQuestion: "Q1"},
	}
	decider := &scriptedDecider{proposal: domain.FollowUpProposal{FollowUp: true, Question: "Why did you choose that approach?", Reason: "probe"}}
	svc := newTestService(t, repo, Settings{FollowUpLimit: 3})
	svc.SetFollowUpDecider(decider)
	notifier := &recordingNotifier{}
	svc.SetEndNotifier(notifier)
	clockAt(svc, deadline.Add(10*time.Second))

	_, err := svc.FollowUp(context.Background(), candidateID, candidateRole, sessionID)
	assertCode(t, err, apperror.CodeInterviewCompleted)
	if decider.calls != 0 || repo.followUpCalls != 0 {
		t.Fatalf("decider=%d follow-up context=%d; want no follow-up work after the deadline", decider.calls, repo.followUpCalls)
	}
	if len(repo.endParams) != 1 || repo.endParams[0].Cause != domain.EndTimeLimit {
		t.Fatalf("end params = %+v", repo.endParams)
	}
	if len(notifier.ended) != 1 {
		t.Fatalf("notified %d sessions, want the live socket told once", len(notifier.ended))
	}
}

func TestFollowUpBeforeTheDeadlineStillAsks(t *testing.T) {
	deadline := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)
	limit := int32(1)
	repo := &fakeRepository{
		getSession:      timedSession(&limit, &deadline),
		followUpPending: &domain.FollowUpContext{Position: 2, QuestionNumber: 1, Ordinal: 1, CoreQuestion: "Q1"},
	}
	decider := &scriptedDecider{proposal: domain.FollowUpProposal{FollowUp: true, Question: "Why did you choose that approach?", Reason: "probe"}}
	svc := newTestService(t, repo, Settings{FollowUpLimit: 3})
	svc.SetFollowUpDecider(decider)
	clockAt(svc, deadline.Add(-time.Second))

	if _, err := svc.FollowUp(context.Background(), candidateID, candidateRole, sessionID); err != nil {
		t.Fatal(err)
	}
	if decider.calls != 1 || repo.completeCalls != 0 {
		t.Fatalf("decider=%d end=%d; want the follow-up decided and the session open", decider.calls, repo.completeCalls)
	}
}

func TestEndTimedOutEndsSessionsPastDeadlineAndGrace(t *testing.T) {
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	first, second := uuid.New(), uuid.New()
	repo := &fakeRepository{
		completeSession: recruitmentSession(), completeEnded: true,
		timedOutRefs: []domain.SessionRef{{ID: first, CandidateID: candidateID}, {ID: second, CandidateID: candidateID}},
		// The second ended meanwhile (its socket ended it, or another pass): End changes nothing.
		endIdle: map[uuid.UUID]bool{second: true},
	}
	notifier := &recordingNotifier{}
	svc := newTestService(t, repo, Settings{})
	svc.SetEndNotifier(notifier)

	ended, err := svc.EndTimedOut(context.Background(), now)
	if err != nil || ended != 1 {
		t.Fatalf("ended=%d err=%v, want 1", ended, err)
	}
	if !repo.timedOutNow.Equal(now) || !repo.timedOutBefore.Equal(now.Add(-domain.TimeLimitGrace)) {
		t.Fatalf("listed at %v with deadline before %v", repo.timedOutNow, repo.timedOutBefore)
	}
	for _, params := range repo.endParams {
		if params.Cause != domain.EndTimeLimit || params.IdleBefore != nil {
			t.Fatalf("end params = %+v", params)
		}
	}
	if len(notifier.ended) != 1 {
		t.Fatalf("notified %d sessions, want 1", len(notifier.ended))
	}
}

func TestEndTimedOutIsolatesFailuresAndPassesListErrors(t *testing.T) {
	broken, healthy := uuid.New(), uuid.New()
	repo := &fakeRepository{
		completeSession: recruitmentSession(), completeEnded: true,
		timedOutRefs: []domain.SessionRef{{ID: broken, CandidateID: candidateID}, {ID: healthy, CandidateID: candidateID}},
		endErrs:      map[uuid.UUID]error{broken: errors.New("database unavailable")},
	}
	svc := newTestService(t, repo, Settings{})
	if ended, err := svc.EndTimedOut(context.Background(), time.Now()); err == nil || ended != 1 {
		t.Fatalf("ended=%d err=%v, want 1 and an error", ended, err)
	}

	listErr := errors.New("database unavailable")
	svc = newTestService(t, &fakeRepository{timedOutErr: listErr}, Settings{})
	if _, err := svc.EndTimedOut(context.Background(), time.Now()); !errors.Is(err, listErr) {
		t.Fatalf("err = %v, want the list error", err)
	}
}
