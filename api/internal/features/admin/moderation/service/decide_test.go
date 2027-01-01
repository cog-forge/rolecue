package service

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// A decision made on a page opened before the Recruiter resubmitted must not decide the new content.
func TestDecidingAnOlderSubmissionIsRefused(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	repo.posting.SubmissionCount = 2
	s := newService(t, repo)
	if _, err := s.Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 1); !errors.Is(err, domain.ErrPostingChanged) {
		t.Fatalf("approve error = %v", err)
	}
	if _, err := s.Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 1, "Not clear", citedRules); !errors.Is(err, domain.ErrPostingChanged) {
		t.Fatalf("reject error = %v", err)
	}
	if repo.posting.Status != domain.PostingStatusPending {
		t.Fatalf("status = %q, want it still pending", repo.posting.Status)
	}
	if _, err := s.Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 2); err != nil {
		t.Fatal(err)
	}
}

func TestApproveOpensPendingPosting(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	got, err := newService(t, repo).Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 0)
	if err != nil || got.Status != domain.PostingStatusOpen {
		t.Fatalf("status=%s err=%v", got.Status, err)
	}
	if repo.decidedStatus != domain.PostingStatusOpen || repo.decidedReason != nil {
		t.Fatalf("decided %s with reason %v", repo.decidedStatus, repo.decidedReason)
	}
	if len(repo.decisions) != 1 || len(repo.decisions[0].RuleIDs) != 0 {
		t.Fatalf("decisions = %+v, want one approval without rules", repo.decisions)
	}
}

func TestRejectStoresTrimmedReason(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	got, err := newService(t, repo).Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, "  Salary range is missing  ", citedRules)
	if err != nil || got.Status != domain.PostingStatusRejected {
		t.Fatalf("status=%s err=%v", got.Status, err)
	}
	if repo.decidedReason == nil || *repo.decidedReason != "Salary range is missing" {
		t.Fatalf("reason = %v", repo.decidedReason)
	}
}

// A retry after a lost response repeats the decision the posting already has; it must succeed.
func TestRepeatedDecisionReturnsCurrentState(t *testing.T) {
	ctx := context.Background()
	repo := postingIn(domain.PostingStatusOpen)
	if got, err := newService(t, repo).Approve(ctx, uuid.New(), "admin", repo.posting.ID, 0); err != nil || got.Status != domain.PostingStatusOpen {
		t.Fatalf("approve again: status=%s err=%v", got.Status, err)
	}
	reason := "Duplicate posting"
	repo = &fakeRepository{posting: &domain.ReviewPosting{ID: uuid.New(), Status: domain.PostingStatusRejected, RejectReason: &reason}}
	got, err := newService(t, repo).Reject(ctx, uuid.New(), "admin", repo.posting.ID, 0, "Another reason", citedRules)
	if err != nil || got.Status != domain.PostingStatusRejected || *got.RejectReason != reason {
		t.Fatalf("reject again: status=%s reason=%v err=%v", got.Status, got.RejectReason, err)
	}
	if repo.decidedReason != nil {
		t.Fatal("a repeated reject overwrote the stored reason")
	}
	if len(repo.decisions) != 0 {
		t.Fatal("a repeated reject recorded a second decision")
	}
}

func TestRejectPassesTheAdminAndTheRulesInPolicyOrder(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	adminID := uuid.New()
	s := newService(t, repo)
	for i := 0; i < 2; i++ {
		if _, err := s.Reject(context.Background(), adminID, "admin", repo.posting.ID, 0, "Not clear", []string{"JP-09", "JP-02", "JP-09"}); err != nil {
			t.Fatalf("attempt %d: %v", i+1, err)
		}
	}
	if len(repo.decisions) != 1 {
		t.Fatalf("decisions = %d, want 1 (the retry changed nothing)", len(repo.decisions))
	}
	if got := repo.decisions[0]; got.AdminID != adminID || !slices.Equal(got.RuleIDs, []string{"JP-02", "JP-09"}) {
		t.Fatalf("decision = %+v", got)
	}
}

// Every refused field is named, so the form can show each problem where it belongs.
func TestRejectNamesTheRefusedFields(t *testing.T) {
	tooLong := strings.Repeat("a", domain.MaxRejectReasonRunes+1)
	for _, tt := range []struct {
		name   string
		reason string
		rules  []string
		want   []apperror.FieldIssue
	}{
		{"no rules", "Not clear", nil, []apperror.FieldIssue{apperror.Field("rule_ids", apperror.ReasonRequired)}},
		{"empty rules", "Not clear", []string{}, []apperror.FieldIssue{apperror.Field("rule_ids", apperror.ReasonRequired)}},
		{"unknown rule", "Not clear", []string{"JP-08", "JP-99"}, []apperror.FieldIssue{apperror.Field("rule_ids", apperror.ReasonInvalid)}},
		{"blank rule", "Not clear", []string{""}, []apperror.FieldIssue{apperror.Field("rule_ids", apperror.ReasonInvalid)}},
		{"no reason", " ", citedRules, []apperror.FieldIssue{apperror.Field("reject_reason", apperror.ReasonRequired)}},
		{"long reason", tooLong, citedRules, []apperror.FieldIssue{apperror.TooLong("reject_reason", domain.MaxRejectReasonRunes)}},
		{"both", "", nil, []apperror.FieldIssue{apperror.Field("reject_reason", apperror.ReasonRequired), apperror.Field("rule_ids", apperror.ReasonRequired)}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			repo := postingIn(domain.PostingStatusPending)
			_, err := newService(t, repo).Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, tt.reason, tt.rules)
			assertCode(t, err, apperror.CodeValidation)
			if got := apperror.FieldsOf(err); !reflect.DeepEqual(got, tt.want) {
				t.Fatalf("fields = %+v, want %+v", got, tt.want)
			}
			if repo.decideCalls != 0 {
				t.Fatal("a refused rejection reached the repository")
			}
		})
	}
}

func TestApproveTwiceIsIdempotent(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	s, logs := newObservedService(t, repo)
	for i := 0; i < 2; i++ {
		got, err := s.Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 0)
		if err != nil || got.Status != domain.PostingStatusOpen {
			t.Fatalf("attempt %d: status=%s err=%v", i+1, got.Status, err)
		}
	}
	if logs.Len() != 1 {
		t.Fatalf("audit lines = %d, want 1 (the retry changed nothing)", logs.Len())
	}
}

// The decision is committed before the re-read, so it must be logged even when the read fails and
// the client's retry then takes the idempotent path.
func TestDecisionIsLoggedEvenWhenReadFails(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	repo.getErr = errors.New("pool timeout")
	s, logs := newObservedService(t, repo)
	adminID := uuid.New()
	if _, err := s.Approve(context.Background(), adminID, "admin", repo.posting.ID, 0); !errors.Is(err, repo.getErr) {
		t.Fatalf("error = %v", err)
	}
	if logs.Len() != 1 {
		t.Fatalf("audit lines = %d, want 1", logs.Len())
	}
	fields := logs.All()[0].ContextMap()
	if fields["admin_id"] != adminID.String() || fields["job_posting_id"] != repo.posting.ID.String() || fields["status"] != "open" {
		t.Fatalf("audit fields = %v", fields)
	}
	repo.getErr = nil
	if got, err := s.Approve(context.Background(), adminID, "admin", repo.posting.ID, 0); err != nil || got.Status != domain.PostingStatusOpen {
		t.Fatalf("retry: status=%s err=%v", got.Status, err)
	}
	if logs.Len() != 1 {
		t.Fatal("the idempotent retry wrote a second audit line")
	}
}

func TestConflictingDecisionIsNotPending(t *testing.T) {
	for _, tt := range []struct {
		name    string
		current domain.PostingStatus
		approve bool
	}{
		{"approve rejected", domain.PostingStatusRejected, true},
		{"reject open", domain.PostingStatusOpen, false},
		{"approve closed", domain.PostingStatusClosed, true},
		{"reject intake closed", domain.PostingStatusIntakeClosed, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			repo := postingIn(tt.current)
			s := newService(t, repo)
			var err error
			if tt.approve {
				_, err = s.Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 0)
			} else {
				_, err = s.Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, "Not suitable", citedRules)
			}
			assertCode(t, err, apperror.CodeJobPostingNotPending)
			if repo.posting.Status != tt.current {
				t.Fatal("a non-pending posting changed state")
			}
		})
	}
}

func TestDecideMissingPostingIsNotFound(t *testing.T) {
	_, err := newService(t, &fakeRepository{}).Approve(context.Background(), uuid.New(), "admin", uuid.New(), 0)
	assertCode(t, err, apperror.CodeJobPostingNotFound)
}

func TestDecidePassesRepositoryErrorsThrough(t *testing.T) {
	sentinel := errors.New("db down")
	repo := postingIn(domain.PostingStatusPending)
	repo.decideErr = sentinel
	if _, err := newService(t, repo).Approve(context.Background(), uuid.New(), "admin", repo.posting.ID, 0); !errors.Is(err, sentinel) {
		t.Fatalf("error = %v", err)
	}
	if repo.getCalls != 0 {
		t.Fatal("a failed decision was followed by a read")
	}
}

func TestRejectReasonValidation(t *testing.T) {
	for _, tt := range []struct {
		name   string
		reason string
	}{
		{"blank", "   "},
		{"too long", strings.Repeat("界", domain.MaxRejectReasonRunes+1)},
		{"nul", "bad\x00reason"},
		{"invalid utf-8", "bad\xffreason"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			repo := postingIn(domain.PostingStatusPending)
			_, err := newService(t, repo).Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, tt.reason, citedRules)
			assertCode(t, err, apperror.CodeValidation)
			if repo.decideCalls != 0 {
				t.Fatal("an invalid reason reached the repository")
			}
		})
	}
	repo := postingIn(domain.PostingStatusPending)
	if _, err := newService(t, repo).Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, strings.Repeat("界", domain.MaxRejectReasonRunes), citedRules); err != nil {
		t.Fatalf("reason at the limit rejected: %v", err)
	}
}
