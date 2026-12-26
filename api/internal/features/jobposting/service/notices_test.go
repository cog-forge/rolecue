package service

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/google/uuid"
)

type mailRecorder struct {
	labels   []string
	messages []email.Message
}

func (r *mailRecorder) Dispatch(label string, m email.Message) {
	r.labels = append(r.labels, label)
	r.messages = append(r.messages, m)
}

// submitRepo adds what the review notice reads: whether the call really sent the posting to the queue, and
// the posting and admins to tell.
type submitRepo struct {
	*fakeRepository
	changed   bool
	notice    domain.SubmissionNotice
	noticeErr error
	lookups   int
}

func (r *submitRepo) SubmitChanged(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) (bool, error) {
	return r.changed, r.Submit(ctx, recruiterID, id, policyVersion)
}

func (r *submitRepo) ResubmitChanged(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) (bool, error) {
	return r.changed, r.Resubmit(ctx, recruiterID, id, policyVersion)
}

func (r *submitRepo) SubmissionNotice(_ context.Context, _ uuid.UUID) (domain.SubmissionNotice, error) {
	r.lookups++
	return r.notice, r.noticeErr
}

func newSubmitRepo(status domain.Status, id uuid.UUID, changed bool) *submitRepo {
	text := validText()
	return &submitRepo{
		fakeRepository: &fakeRepository{record: domain.Record{StoredText: &text, JobPosting: domain.JobPosting{ID: id, Status: status}}},
		changed:        changed,
		notice:         domain.SubmissionNotice{Title: "Go <Dev>", RecruiterName: "Rec & Co", AdminEmails: []string{"a@example.test", "b@example.test"}},
	}
}

func newNoticeService(t *testing.T, repo Repository, rec *mailRecorder, templateID string) *Service {
	t.Helper()
	s := newService(t, repo, newStore())
	if err := s.SetNotices(rec, "https://rolecue.test/", templateID); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestSubmitEmailsEveryAdminOnce(t *testing.T) {
	id, recruiter := uuid.New(), uuid.New()
	rec := &mailRecorder{}
	s := newNoticeService(t, newSubmitRepo(domain.StatusPending, id, true), rec, "tpl-review")

	if _, err := s.Submit(context.Background(), recruiter, recruiterRole, id, postingpolicy.Version()); err != nil {
		t.Fatal(err)
	}

	if len(rec.messages) != 2 {
		t.Fatalf("dispatched %d mails, want one per admin: %v", len(rec.messages), rec.labels)
	}
	for i, to := range []string{"a@example.test", "b@example.test"} {
		m := rec.messages[i]
		if m.To != to || m.Template == nil || m.Template.ID != "tpl-review" || m.ID == "" || m.Subject != "" {
			t.Fatalf("message %d = %+v", i, m)
		}
		vars := m.Template.Variables
		if vars["POSTING_TITLE"] != "Go &lt;Dev&gt;" || vars["RECRUITER_NAME"] != "Rec &amp; Co" ||
			vars["REVIEW_URL"] != "https://rolecue.test/admin/job-postings/"+id.String() || vars["ACTION"] != "submitted" {
			t.Fatalf("variables = %v", vars)
		}
	}
	if rec.messages[0].ID == rec.messages[1].ID {
		t.Fatal("each mail needs its own idempotency ID")
	}
}

func TestResubmitSaysResubmitted(t *testing.T) {
	id := uuid.New()
	rec := &mailRecorder{}
	s := newNoticeService(t, newSubmitRepo(domain.StatusRejected, id, true), rec, "tpl-review")

	if _, err := s.Resubmit(context.Background(), uuid.New(), recruiterRole, id, postingpolicy.Version()); err != nil {
		t.Fatal(err)
	}
	if len(rec.messages) != 2 || rec.messages[0].Template.Variables["ACTION"] != "resubmitted" {
		t.Fatalf("messages = %+v", rec.messages)
	}
}

// Submitting a posting that is already in the queue is accepted and changes nothing, so it tells no one.
func TestRepeatedSubmitSendsNothing(t *testing.T) {
	id := uuid.New()
	repo := newSubmitRepo(domain.StatusPending, id, false)
	rec := &mailRecorder{}
	s := newNoticeService(t, repo, rec, "tpl-review")

	if _, err := s.Submit(context.Background(), uuid.New(), recruiterRole, id, postingpolicy.Version()); err != nil {
		t.Fatal(err)
	}
	if len(rec.messages) != 0 || repo.lookups != 0 {
		t.Fatalf("a repeat dispatched %v after %d lookups", rec.labels, repo.lookups)
	}
}

func TestSubmitSucceedsWithoutAdminsAndWhenTheLookupFails(t *testing.T) {
	id := uuid.New()

	noAdmins := newSubmitRepo(domain.StatusPending, id, true)
	noAdmins.notice.AdminEmails = nil
	rec := &mailRecorder{}
	if _, err := newNoticeService(t, noAdmins, rec, "tpl-review").Submit(context.Background(), uuid.New(), recruiterRole, id, postingpolicy.Version()); err != nil {
		t.Fatalf("Submit() without admins = %v", err)
	}
	if len(rec.messages) != 0 {
		t.Fatalf("dispatched %v with no admin to tell", rec.labels)
	}

	failing := newSubmitRepo(domain.StatusPending, id, true)
	failing.noticeErr = errors.New("database unavailable")
	rec = &mailRecorder{}
	if _, err := newNoticeService(t, failing, rec, "tpl-review").Submit(context.Background(), uuid.New(), recruiterRole, id, postingpolicy.Version()); err != nil {
		t.Fatalf("Submit() after a failed lookup = %v", err)
	}
	if len(rec.messages) != 0 {
		t.Fatalf("dispatched %v after a failed lookup", rec.labels)
	}
}

func TestReviewNoticeStaysOffWithoutItsTemplateOrAReportingRepository(t *testing.T) {
	id := uuid.New()
	repo := newSubmitRepo(domain.StatusPending, id, true)
	rec := &mailRecorder{}
	if _, err := newNoticeService(t, repo, rec, "").Submit(context.Background(), uuid.New(), recruiterRole, id, postingpolicy.Version()); err != nil {
		t.Fatal(err)
	}
	if len(rec.messages) != 0 || repo.lookups != 0 {
		t.Fatalf("a blank template must skip the notice before any lookup")
	}

	plain := &fakeRepository{record: newSubmitRepo(domain.StatusPending, id, true).record} // cannot say whether it changed anything
	rec = &mailRecorder{}
	if _, err := newNoticeService(t, plain, rec, "tpl-review").Submit(context.Background(), uuid.New(), recruiterRole, id, postingpolicy.Version()); err != nil {
		t.Fatal(err)
	}
	if len(rec.messages) != 0 {
		t.Fatalf("dispatched %v without knowing the submit changed anything", rec.labels)
	}
}

func TestSetNoticesRequiresADispatcher(t *testing.T) {
	if err := newService(t, &fakeRepository{}, newStore()).SetNotices(nil, "https://rolecue.test", "tpl"); err == nil {
		t.Fatal("SetNotices(nil) error = nil, want an error")
	}
}
