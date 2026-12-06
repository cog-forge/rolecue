package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
)

func interviewedContext(status domain.ApplicationStatus) domain.NoticeContext {
	nc := noticeContextFor(noticeAppA, "ada@example.test", &noticeDeadline)
	nc.Status = status
	return nc
}

func TestInterviewedNoticeGoesToTheRecruiter(t *testing.T) {
	repo := &noticeFake{fakeRepository: &fakeRepository{}, contexts: []domain.NoticeContext{interviewedContext(domain.StatusInterviewed)}}
	rec := &noticeRecorder{}
	s := newNoticeService(t, repo, rec, fullNoticeTemplates())

	s.NotifyInterviewed(context.Background(), noticeAppA)

	assertNotices(t, rec, []wantNotice{{noticeAppA, noticeInterviewed, "owner@example.test", "tpl-interviewed"}})
	vars := rec.messages[0].Template.Variables
	wantLink := "https://rolecue.test/recruiter/job-postings/" + postingID.String() + "/applications/" + noticeAppA.String()
	if vars["APPLICATION_URL"] != wantLink || vars["POSTING_TITLE"] != "Backend Engineer" || vars["CANDIDATE_NAME"] != "Ada Lovelace" {
		t.Fatalf("variables = %v", vars)
	}
}

// The end of a session moves an Application only while it still waits for its interview. One that was
// auto-rejected in the meantime stays rejected, and the Recruiter must not hear that it was interviewed.
func TestInterviewedNoticeSkipsAnApplicationThatIsNotInterviewed(t *testing.T) {
	for _, status := range []domain.ApplicationStatus{domain.StatusRejected, domain.StatusInterviewEligible, domain.StatusApproved} {
		repo := &noticeFake{fakeRepository: &fakeRepository{}, contexts: []domain.NoticeContext{interviewedContext(status)}}
		rec := &noticeRecorder{}
		s := newNoticeService(t, repo, rec, fullNoticeTemplates())

		s.NotifyInterviewed(context.Background(), noticeAppA)

		if len(rec.messages) != 0 {
			t.Fatalf("status %s: dispatched %v, want nothing", status, rec.labels)
		}
	}
}

func TestInterviewedNoticeStaysOffWithoutItsTemplate(t *testing.T) {
	repo := &noticeFake{fakeRepository: &fakeRepository{}, contexts: []domain.NoticeContext{interviewedContext(domain.StatusInterviewed)}}
	rec := &noticeRecorder{}
	templates := fullNoticeTemplates()
	templates.Interviewed = ""
	s := newNoticeService(t, repo, rec, templates)

	s.NotifyInterviewed(context.Background(), noticeAppA)

	if len(rec.messages) != 0 || len(repo.lookups) != 0 {
		t.Fatalf("a blank template must skip the notice before any lookup: sent %v, lookups %v", rec.labels, repo.lookups)
	}
}

func TestNotifyInterviewedNeverFailsWhenTheLookupFails(t *testing.T) {
	repo := &noticeFake{fakeRepository: &fakeRepository{}, lookupErr: context.DeadlineExceeded}
	rec := &noticeRecorder{}
	s := newNoticeService(t, repo, rec, fullNoticeTemplates())

	s.NotifyInterviewed(context.Background(), noticeAppA)

	if len(rec.messages) != 0 {
		t.Fatalf("dispatched %v after a failed lookup", rec.labels)
	}
}
