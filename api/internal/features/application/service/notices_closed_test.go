package service

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
)

func closedFake(closes ...domain.ClosedPosting) *noticeFake {
	return &noticeFake{
		fakeRepository: &fakeRepository{}, contexts: defaultNoticeContexts(), closes: closes,
		postingContexts: []domain.PostingNoticeContext{{PostingID: postingID, Title: "Backend <Go>", RecruiterEmail: "owner@example.test"}},
	}
}

// closedMessages are the posting-closed notices among everything a trigger dispatched.
func closedMessages(rec *noticeRecorder) []email.Message {
	var out []email.Message
	for i, label := range rec.labels {
		if strings.HasSuffix(label, ":"+string(noticePostingClosed)) {
			out = append(out, rec.messages[i])
		}
	}
	return out
}

func TestPostingClosedNoticeFromEveryCloseTrigger(t *testing.T) {
	triggers := map[string]func(s *Service) error{
		"approving the last CV": func(s *Service) error {
			_, err := s.ApproveCV(context.Background(), recruiterID, recruiterRole, postingID, noticeAppA)
			return err
		},
		"closing intake": func(s *Service) error {
			_, err := s.CloseIntake(context.Background(), recruiterID, recruiterRole, postingID)
			return err
		},
		"the final decision": func(s *Service) error {
			_, err := s.Decide(context.Background(), recruiterID, recruiterRole, postingID, noticeAppA, domain.DecisionApprove, nil)
			return err
		},
		"the expiry pass": func(s *Service) error {
			_, err := s.AutoRejectExpired(context.Background(), time.Now())
			return err
		},
	}
	for name, run := range triggers {
		t.Run(name, func(t *testing.T) {
			repo := closedFake(domain.ClosedPosting{PostingID: postingID, RefundedCoins: 7})
			rec := &noticeRecorder{}
			s := newNoticeService(t, repo, rec, fullNoticeTemplates())

			if err := run(s); err != nil {
				t.Fatal(err)
			}

			got := closedMessages(rec)
			if len(got) != 1 {
				t.Fatalf("posting-closed notices = %d (%v), want 1", len(got), rec.labels)
			}
			m := got[0]
			if m.To != "owner@example.test" || m.Template == nil || m.Template.ID != "tpl-posting-closed" || m.ID == "" {
				t.Fatalf("message = %+v", m)
			}
			vars := m.Template.Variables
			if vars["POSTING_TITLE"] != "Backend &lt;Go&gt;" || vars["REFUND_COINS"] != "7" ||
				vars["POSTING_URL"] != "https://rolecue.test/recruiter/job-postings/"+postingID.String() {
				t.Fatalf("variables = %v", vars)
			}
			if want := "posting:" + postingID.String() + ":" + string(noticePostingClosed); !containsLabel(rec.labels, want) {
				t.Fatalf("labels %v lack %q", rec.labels, want)
			}
		})
	}
}

func containsLabel(labels []string, want string) bool {
	for _, l := range labels {
		if l == want {
			return true
		}
	}
	return false
}

func TestPostingClosedNoticeIsSentOnlyForAPostingThatClosed(t *testing.T) {
	repo := closedFake() // the transaction closed nothing
	rec := &noticeRecorder{}
	s := newNoticeService(t, repo, rec, fullNoticeTemplates())

	if _, err := s.CloseIntake(context.Background(), recruiterID, recruiterRole, postingID); err != nil {
		t.Fatal(err)
	}
	if got := closedMessages(rec); len(got) != 0 || len(repo.postingLookups) != 0 {
		t.Fatalf("sent %v after %d lookups for a posting that did not close", rec.labels, len(repo.postingLookups))
	}
}

func TestPostingClosedNoticeIsNotSentWhenTheWriteFails(t *testing.T) {
	repo := closedFake(domain.ClosedPosting{PostingID: postingID, RefundedCoins: 2})
	repo.decideErr = context.DeadlineExceeded
	rec := &noticeRecorder{}
	s := newNoticeService(t, repo, rec, fullNoticeTemplates())

	if _, err := s.Decide(context.Background(), recruiterID, recruiterRole, postingID, noticeAppA, domain.DecisionReject, nil); err == nil {
		t.Fatal("Decide() error = nil, want the repository error")
	}
	if got := closedMessages(rec); len(got) != 0 {
		t.Fatalf("a rolled-back close must not be announced: %v", rec.labels)
	}
}

func TestPostingClosedNoticeStaysOffWithoutItsTemplateAndSurvivesALookupFailure(t *testing.T) {
	repo := closedFake(domain.ClosedPosting{PostingID: postingID, RefundedCoins: 2})
	rec := &noticeRecorder{}
	templates := fullNoticeTemplates()
	templates.PostingClosed = ""
	s := newNoticeService(t, repo, rec, templates)
	if _, err := s.CloseIntake(context.Background(), recruiterID, recruiterRole, postingID); err != nil {
		t.Fatal(err)
	}
	if len(repo.postingLookups) != 0 || len(closedMessages(rec)) != 0 {
		t.Fatalf("a blank template must skip the notice before any lookup")
	}

	failing := closedFake(domain.ClosedPosting{PostingID: postingID})
	failing.lookupErr = context.DeadlineExceeded
	rec = &noticeRecorder{}
	s = newNoticeService(t, failing, rec, fullNoticeTemplates())
	if _, err := s.CloseIntake(context.Background(), recruiterID, recruiterRole, postingID); err != nil {
		t.Fatalf("the close stands when the lookup fails: %v", err)
	}
	if len(closedMessages(rec)) != 0 {
		t.Fatalf("dispatched after a failed lookup: %v", rec.labels)
	}
}
