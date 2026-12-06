package service

import (
	"context"
	"errors"
	"testing"
	"time"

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
