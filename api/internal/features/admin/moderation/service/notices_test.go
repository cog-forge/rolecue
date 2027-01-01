package service

import (
	"context"
	"errors"
	"html"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/google/uuid"
	"go.uber.org/zap"
	"go.uber.org/zap/zaptest/observer"
)

type noticeRecorder struct{ messages []email.Message }

func (r *noticeRecorder) Dispatch(_ string, m email.Message) { r.messages = append(r.messages, m) }

func TestDecisionNotices(t *testing.T) {
	for _, approve := range []bool{true, false} {
		t.Run(map[bool]string{true: "approve", false: "reject"}[approve], func(t *testing.T) {
			repo := postingIn(domain.PostingStatusPending)
			repo.posting.Title = "<Engineer>"
			repo.posting.Recruiter.Email = "owner@example.test"
			s := newService(t, repo)
			recorder := &noticeRecorder{}
			if err := s.SetNotices(recorder, "https://rolecue.test/", "approved-template", "rejected-template"); err != nil {
				t.Fatal(err)
			}
			decide := func() {
				var err error
				if approve {
					_, err = s.Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 0)
				} else {
					_, err = s.Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, "<Add salary>", citedRules)
				}
				if err != nil {
					t.Fatal(err)
				}
			}
			decide()
			decide()
			if len(recorder.messages) != 1 {
				t.Fatal("duplicate dispatch")
			}
			m := recorder.messages[0]
			if m.To != repo.posting.Recruiter.Email || m.ID == "" || m.Template == nil || m.Template.Variables["POSTING_TITLE"] != "&lt;Engineer&gt;" || m.Template.Variables["POSTING_URL"] != "https://rolecue.test/recruiter/job-postings/"+repo.posting.ID.String() {
				t.Fatal("wrong notice data")
			}
			if approve {
				if m.Template.ID != "approved-template" || m.Subject != "" || m.Body != "" {
					t.Fatal("approval must reference hosted content only")
				}
			} else {
				if m.Template.ID != "rejected-template" || m.Template.Variables["REJECT_REASON_1"] != "[JP-08] &lt;Add salary&gt;" {
					t.Fatal("missing rejection data")
				}
				repo.posting.Status = domain.PostingStatusPending
				repo.posting.ReviewSubmitted = true
				decide()
				if len(recorder.messages) != 2 || recorder.messages[1].ID == m.ID {
					t.Fatal("resubmission needs a new notice")
				}
			}
		})
	}
}

type failingNoticeSender struct {
	calls int
	ids   []string
}

func (s *failingNoticeSender) Send(_ context.Context, m email.Message) error {
	s.calls++
	s.ids = append(s.ids, m.ID)
	return errors.New("provider unavailable")
}

func TestNFR6_ModerationNoticeFailure(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	s := newService(t, repo)
	sender := &failingNoticeSender{}
	core, logs := observer.New(zap.WarnLevel)
	dispatcher := email.NewDispatcher(sender, email.DispatcherOptions{MaxAttempts: 3, Logger: &logger.Logger{Logger: zap.New(core)}})
	if err := s.SetNotices(dispatcher, "https://rolecue.test", "approved-template", "rejected-template"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 0); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if err := dispatcher.Close(ctx); err != nil {
		t.Fatal(err)
	}
	if repo.posting.Status != domain.PostingStatusOpen || sender.calls != 3 {
		t.Fatal("decision changed or retry count incorrect")
	}
	for _, id := range sender.ids {
		if id != sender.ids[0] {
			t.Fatal("retry changed idempotency key")
		}
	}
	if retries := logs.FilterMessage("email attempt failed, retrying").Len(); retries != 2 {
		t.Fatalf("recorded retries = %d, want 2", retries)
	}
	dropped := logs.FilterMessage("email dropped").All()
	if len(dropped) != 1 || dropped[0].ContextMap()["outcome"] != "dropped" {
		t.Fatal("permanent delivery failure must be visible in the operator log")
	}
	t.Logf("N-6: 1 moderation email fault checked for a committed decision, 2 retries and visible exhaustion")
}

type blockedNoticeSender struct{ started, release chan struct{} }

func (s blockedNoticeSender) Send(ctx context.Context, _ email.Message) error {
	close(s.started)
	select {
	case <-s.release:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
func TestSlowNoticeDoesNotBlockDecision(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	s := newService(t, repo)
	sender := blockedNoticeSender{make(chan struct{}), make(chan struct{})}
	dispatcher := email.NewDispatcher(sender, email.DispatcherOptions{})
	if err := s.SetNotices(dispatcher, "https://rolecue.test", "approved-template", "rejected-template"); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() {
		_, err := s.Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 0)
		done <- err
	}()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Error("decision blocked by sender")
	}
	close(sender.release)
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if err := dispatcher.Close(ctx); err != nil {
		t.Fatal(err)
	}
}

func TestFailedDecisionDoesNotDispatch(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	repo.decideErr = errors.New("database unavailable")
	s := newService(t, repo)
	recorder := &noticeRecorder{}
	if err := s.SetNotices(recorder, "https://rolecue.test", "approved-template", "rejected-template"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 0); err == nil {
		t.Fatal("expected decision failure")
	}
	if len(recorder.messages) != 0 {
		t.Fatal("uncommitted decision dispatched")
	}
}

// The longest text a rejection can hold: every rule of the policy cited and a reason at its limit in which every
// character is escaped at full length, or takes the most bytes.
func TestHostedRejectionPreservesTheLongestEscapedText(t *testing.T) {
	var all []string
	for _, rule := range postingpolicy.Rules() {
		all = append(all, rule.ID)
	}
	for name, reason := range map[string]string{
		"escaped":    "a" + strings.Repeat("'", domain.MaxRejectReasonRunes-1),
		"multi-byte": "a" + strings.Repeat("\U0001F600", domain.MaxRejectReasonRunes-1),
		"mixed":      strings.Repeat("'&<界", domain.MaxRejectReasonRunes/4),
	} {
		t.Run(name, func(t *testing.T) {
			repo := postingIn(domain.PostingStatusPending)
			s := newService(t, repo)
			recorder := &noticeRecorder{}
			if err := s.SetNotices(recorder, "https://rolecue.test", "approved", "rejected"); err != nil {
				t.Fatal(err)
			}
			if _, err := s.Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, reason, all); err != nil {
				t.Fatal(err)
			}
			variables := recorder.messages[0].Template.Variables
			var joined strings.Builder
			for _, key := range []string{"REJECT_REASON_1", "REJECT_REASON_2", "REJECT_REASON_3", "REJECT_REASON_4"} {
				value, ok := variables[key]
				if !ok || len(value) > 2000 {
					t.Fatalf("%s: present=%v length=%d, want at most 2000", key, ok, len(value))
				}
				joined.WriteString(value)
			}
			if want := "[" + strings.Join(all, ", ") + "] " + reason; html.UnescapeString(joined.String()) != want {
				t.Fatal("the rejection text was truncated or changed")
			}
		})
	}
}

func TestRejectionNoticeCitesTheRulesInPolicyOrder(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	s := newService(t, repo)
	recorder := &noticeRecorder{}
	if err := s.SetNotices(recorder, "https://rolecue.test", "approved", "rejected"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, "Remove the phone number", []string{"JP-10", "JP-08", "JP-10"}); err != nil {
		t.Fatal(err)
	}
	if got := recorder.messages[0].Template.Variables["REJECT_REASON_1"]; got != "[JP-08, JP-10] Remove the phone number" {
		t.Fatalf("REJECT_REASON_1 = %q", got)
	}
}
