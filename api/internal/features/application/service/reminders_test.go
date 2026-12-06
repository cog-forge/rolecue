package service

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/google/uuid"
)

type claimCall struct {
	now  time.Time
	lead time.Duration
}

// reminderFake hands out the claimed Applications batch by batch, the way the claiming UPDATE does: an
// Application is returned once and never again.
type reminderFake struct {
	*noticeFake
	batches  [][]uuid.UUID
	calls    []claimCall
	claimErr error
	released [][]uuid.UUID
}

// ReleaseInterviewReminders gives the Applications back: the next claim returns them again.
func (f *reminderFake) ReleaseInterviewReminders(_ context.Context, ids []uuid.UUID) error {
	f.released = append(f.released, slices.Clone(ids))
	f.batches = append(f.batches, slices.Clone(ids))
	return nil
}

// fullQueue is the Dispatcher with no room left: it takes nothing and says so.
type fullQueue struct{ dropped []string }

func (q *fullQueue) Dispatch(label string, _ email.Message) { q.dropped = append(q.dropped, label) }
func (q *fullQueue) TryDispatch(label string, _ email.Message) bool {
	q.dropped = append(q.dropped, label)
	return false
}

func (f *reminderFake) ClaimInterviewReminders(_ context.Context, now time.Time, lead time.Duration) ([]uuid.UUID, error) {
	f.calls = append(f.calls, claimCall{now: now, lead: lead})
	if f.claimErr != nil {
		return nil, f.claimErr
	}
	if len(f.batches) == 0 {
		return nil, nil
	}
	batch := f.batches[0]
	f.batches = f.batches[1:]
	return batch, nil
}

func newReminderService(t *testing.T, repo *reminderFake, d MailDispatcher, tpl NoticeTemplates) *Service {
	t.Helper()
	s, err := New(repo, newApplyCVStore())
	if err != nil {
		t.Fatal(err)
	}
	if d != nil {
		if err := s.SetNotices(d, "https://rolecue.test", tpl); err != nil {
			t.Fatal(err)
		}
	}
	return s
}

func TestSendInterviewRemindersNotifiesEachClaimedApplicationOnce(t *testing.T) {
	repo := &reminderFake{
		noticeFake: &noticeFake{fakeRepository: &fakeRepository{}, contexts: defaultNoticeContexts()},
		batches:    [][]uuid.UUID{{noticeAppA, noticeAppB}},
	}
	rec := &noticeRecorder{}
	s := newReminderService(t, repo, rec, fullNoticeTemplates())
	now := time.Date(2026, 11, 5, 20, 0, 0, 0, time.UTC)

	sent, err := s.SendInterviewReminders(context.Background(), now, 6*time.Hour)
	if err != nil || sent != 2 {
		t.Fatalf("first pass = %d, %v; want 2, nil", sent, err)
	}
	assertNotices(t, rec, []wantNotice{
		{noticeAppA, noticeInterviewReminder, "ada@example.test", "tpl-interview-reminder"},
		{noticeAppB, noticeInterviewReminder, "bob@example.test", "tpl-interview-reminder"},
	})
	vars := rec.messages[0].Template.Variables
	if vars["INTERVIEW_DEADLINE"] != "2026-11-06 02:30 UTC" || vars["POSTING_TITLE"] != "Backend Engineer" ||
		vars["CANDIDATE_NAME"] != "Ada Lovelace" || vars["APPLICATION_URL"] != "https://rolecue.test/applications/"+noticeAppA.String() {
		t.Fatalf("variables = %v", vars)
	}

	// The second pass claims nothing new, so nobody is reminded twice.
	sent, err = s.SendInterviewReminders(context.Background(), now.Add(10*time.Minute), 6*time.Hour)
	if err != nil || sent != 0 || len(rec.messages) != 2 {
		t.Fatalf("second pass = %d, %v with %d messages; want 0, nil, 2", sent, err, len(rec.messages))
	}
	if len(repo.calls) != 2 || repo.calls[0].lead != 6*time.Hour || !repo.calls[0].now.Equal(now) {
		t.Fatalf("claim calls = %+v", repo.calls)
	}
}

// Claiming marks an Application as reminded for good, so a pass that cannot send must not claim.
func TestRemindersDoNotClaimWhenNothingCanBeSent(t *testing.T) {
	noTemplate := fullNoticeTemplates()
	noTemplate.InterviewReminder = ""
	for name, build := range map[string]func(repo *reminderFake) *Service{
		"template left blank": func(repo *reminderFake) *Service {
			return newReminderService(t, repo, &noticeRecorder{}, noTemplate)
		},
		"notices never bound": func(repo *reminderFake) *Service { return newReminderService(t, repo, nil, NoticeTemplates{}) },
	} {
		repo := &reminderFake{
			noticeFake: &noticeFake{fakeRepository: &fakeRepository{}, contexts: defaultNoticeContexts()},
			batches:    [][]uuid.UUID{{noticeAppA}},
		}
		sent, err := build(repo).SendInterviewReminders(context.Background(), time.Now(), 6*time.Hour)
		if err != nil || sent != 0 || len(repo.calls) != 0 {
			t.Fatalf("%s: sent %d, err %v, claims %d; want nothing claimed", name, sent, err, len(repo.calls))
		}
	}
}

func TestRemindersReportAClaimFailureAndSendNothing(t *testing.T) {
	repo := &reminderFake{
		noticeFake: &noticeFake{fakeRepository: &fakeRepository{}, contexts: defaultNoticeContexts()},
		claimErr:   errors.New("database unavailable"),
	}
	rec := &noticeRecorder{}
	s := newReminderService(t, repo, rec, fullNoticeTemplates())

	if _, err := s.SendInterviewReminders(context.Background(), time.Now(), 6*time.Hour); err == nil {
		t.Fatal("SendInterviewReminders() error = nil, want the claim error")
	}
	if len(rec.messages) != 0 {
		t.Fatalf("dispatched %v after a failed claim", rec.labels)
	}
}

// The claim marks an Application as reminded before the mail is queued, so a mail the queue cannot take must
// give the claim back, or the Candidate is never reminded.
func TestAFullQueueGivesTheClaimBackSoTheNextPassRetries(t *testing.T) {
	repo := &reminderFake{
		noticeFake: &noticeFake{fakeRepository: &fakeRepository{}, contexts: defaultNoticeContexts()},
		batches:    [][]uuid.UUID{{noticeAppA, noticeAppB}},
	}
	full := &fullQueue{}
	s := newReminderService(t, repo, full, fullNoticeTemplates())
	now := time.Date(2026, 11, 5, 20, 0, 0, 0, time.UTC)

	sent, err := s.SendInterviewReminders(context.Background(), now, 6*time.Hour)
	if err != nil || sent != 0 {
		t.Fatalf("a full queue: sent %d, err %v; want 0, nil", sent, err)
	}
	if len(repo.released) != 1 || !slices.Equal(repo.released[0], []uuid.UUID{noticeAppA, noticeAppB}) {
		t.Fatalf("released = %v, want both Applications given back", repo.released)
	}

	rec := &noticeRecorder{}
	s = newReminderService(t, repo, rec, fullNoticeTemplates())
	sent, err = s.SendInterviewReminders(context.Background(), now.Add(10*time.Minute), 6*time.Hour)
	if err != nil || sent != 2 || len(rec.messages) != 2 {
		t.Fatalf("the retry: sent %d, err %v, %d mails; want 2, nil, 2", sent, err, len(rec.messages))
	}
}

func TestAFailedLookupGivesTheClaimBack(t *testing.T) {
	repo := &reminderFake{
		noticeFake: &noticeFake{fakeRepository: &fakeRepository{}, contexts: defaultNoticeContexts(), lookupErr: errors.New("database unavailable")},
		batches:    [][]uuid.UUID{{noticeAppA}},
	}
	rec := &noticeRecorder{}
	s := newReminderService(t, repo, rec, fullNoticeTemplates())

	if sent, err := s.SendInterviewReminders(context.Background(), time.Now(), 6*time.Hour); err != nil || sent != 0 {
		t.Fatalf("sent %d, err %v; want 0, nil", sent, err)
	}
	if len(repo.released) != 1 || len(rec.messages) != 0 {
		t.Fatalf("released %v with %d mails; want the claim given back and nothing sent", repo.released, len(rec.messages))
	}
}

// Between the claim and the mail the Candidate may have finished the interview or run out of time: the
// reminder is checked against the state read for the mail, and a stale one is dropped, not retried.
func TestReminderIsDroppedWhenTheApplicationIsNoLongerWaiting(t *testing.T) {
	now := time.Date(2026, 11, 5, 20, 0, 0, 0, time.UTC)
	past := now.Add(-time.Minute)
	for name, mutate := range map[string]func(*domain.NoticeContext){
		"interviewed in the meantime": func(nc *domain.NoticeContext) { nc.Status = domain.StatusInterviewed },
		"rejected in the meantime":    func(nc *domain.NoticeContext) { nc.Status = domain.StatusRejected },
		"deadline already passed":     func(nc *domain.NoticeContext) { nc.InterviewDeadline = &past },
	} {
		nc := noticeContextFor(noticeAppA, "ada@example.test", &noticeDeadline)
		mutate(&nc)
		repo := &reminderFake{
			noticeFake: &noticeFake{fakeRepository: &fakeRepository{}, contexts: []domain.NoticeContext{nc}},
			batches:    [][]uuid.UUID{{noticeAppA}},
		}
		rec := &noticeRecorder{}
		s := newReminderService(t, repo, rec, fullNoticeTemplates())

		sent, err := s.SendInterviewReminders(context.Background(), now, 6*time.Hour)
		if err != nil || sent != 0 || len(rec.messages) != 0 {
			t.Fatalf("%s: sent %d, err %v, mails %v; want nothing", name, sent, err, rec.labels)
		}
		if len(repo.released) != 0 {
			t.Fatalf("%s: a stale reminder must not be given back for a retry: %v", name, repo.released)
		}
	}
}
