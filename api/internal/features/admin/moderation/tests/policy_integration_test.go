//go:build integration

package tests

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/repository"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/google/uuid"
)

// decisionRow is one row of posting_moderation_decisions.
type decisionRow struct {
	adminID         *uuid.UUID
	decision        string
	ruleIDs         []string
	reason          *string
	policyVersion   string
	submissionCount int32
	aiReviewID      *uuid.UUID
}

func (s *seed) decisions(postingID uuid.UUID) []decisionRow {
	s.t.Helper()
	rows, err := s.pool.Query(s.ctx, `SELECT admin_id, decision, rule_ids, reason, policy_version, submission_count, ai_review_id
		FROM public.posting_moderation_decisions WHERE job_posting_id = $1 ORDER BY created_at`, postingID)
	if err != nil {
		s.t.Fatal(err)
	}
	defer rows.Close()
	var out []decisionRow
	for rows.Next() {
		var row decisionRow
		if err := rows.Scan(&row.adminID, &row.decision, &row.ruleIDs, &row.reason, &row.policyVersion, &row.submissionCount, &row.aiReviewID); err != nil {
			s.t.Fatal(err)
		}
		out = append(out, row)
	}
	if err := rows.Err(); err != nil {
		s.t.Fatal(err)
	}
	return out
}

func (s *seed) storedRules(postingID uuid.UUID) []string {
	s.t.Helper()
	var ids []string
	if err := s.pool.QueryRow(s.ctx, `SELECT reject_rule_ids FROM public.job_postings WHERE id = $1`, postingID).Scan(&ids); err != nil {
		s.t.Fatal(err)
	}
	return ids
}

// resubmit does to the posting what the Recruiter's resubmission does (SubmitPosting in the jobposting feature).
func (s *seed) resubmit(postingID uuid.UUID) {
	s.t.Helper()
	s.exec(`UPDATE public.job_postings SET status = 'pending', reject_reason = NULL, reject_rule_ids = '{}',
		review_submitted = true, submission_count = submission_count + 1 WHERE id = $1`, postingID)
}

// scriptedReviewer returns a review with this summary; the AI model itself is not part of these tests.
type scriptedReviewer struct{ summary string }

func (r *scriptedReviewer) Review(_ context.Context, _ domain.ReviewPosting, language string) (domain.AIReviewSummary, error) {
	return domain.AIReviewSummary{
		Recommendation: domain.RecommendReview, Summary: r.summary, Language: language, PolicyVersion: postingpolicy.Version(),
		PolicyChecks:    []domain.PolicyCheck{{RuleID: "JP-08", Severity: "must_fix", Status: domain.CheckViolation, Evidence: "Go"}},
		FieldComparison: []domain.FieldComparison{{Field: "salary", PostingValue: "1", JDValue: "2", Result: domain.CompareMismatch}},
	}, nil
}

func TestRejectionRecordsTheRulesTheAdminAndTheAIReview(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool)
	svc.SetAIReviewer(&scriptedReviewer{summary: "Check the title."})
	text := "Senior Go engineer."
	admin, id := s.admin(), s.submittedPosting(s.recruiter(), nil, &text)
	s.exec(`UPDATE public.job_postings SET submission_count = 1 WHERE id = $1`, id)
	if _, err := svc.ReviewWithAI(ctx, admin, "admin", id, "en"); err != nil {
		t.Fatal(err)
	}
	// The latest review is the one the Admin decided with.
	if _, err := svc.ReviewWithAI(ctx, admin, "admin", id, "en"); err != nil {
		t.Fatal(err)
	}
	var latest uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM public.posting_ai_reviews WHERE job_posting_id = $1 ORDER BY created_at DESC LIMIT 1`, id).Scan(&latest); err != nil {
		t.Fatal(err)
	}

	got, err := svc.Reject(ctx, admin, "admin", id, s.submission(id), "Remove the phone number", []string{"JP-10", "JP-08"})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"JP-08", "JP-10"}
	if got.Status != domain.PostingStatusRejected || !slices.Equal(got.RejectRuleIDs, want) || !slices.Equal(got.LastRejectRuleIDs, want) {
		t.Fatalf("rejected posting = status %s rules %v last %v", got.Status, got.RejectRuleIDs, got.LastRejectRuleIDs)
	}
	if stored := s.storedRules(id); !slices.Equal(stored, want) {
		t.Fatalf("stored reject_rule_ids = %v, want %v", stored, want)
	}
	// Repeating the decision is safe and leaves the history alone.
	if _, err := svc.Reject(ctx, admin, "admin", id, s.submission(id), "Another reason", []string{"JP-01"}); err != nil {
		t.Fatal(err)
	}
	rows := s.decisions(id)
	if len(rows) != 1 {
		t.Fatalf("decision rows = %d, want 1", len(rows))
	}
	row := rows[0]
	if row.adminID == nil || *row.adminID != admin || row.decision != "rejected" || !slices.Equal(row.ruleIDs, want) ||
		row.reason == nil || *row.reason != "Remove the phone number" || row.policyVersion != postingpolicy.Version() ||
		row.submissionCount != 1 || row.aiReviewID == nil || *row.aiReviewID != latest {
		t.Fatalf("decision row = %+v, want review %s", row, latest)
	}
}

func TestApprovalClearsTheRulesAndRecordsTheDecision(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool)
	text := "Senior Go engineer."
	admin, id := s.admin(), s.submittedPosting(s.recruiter(), nil, &text)
	s.exec(`UPDATE public.job_postings SET submission_count = 2, reject_rule_ids = '{JP-08}' WHERE id = $1`, id)
	// A review of the first submission does not belong to this decision.
	s.exec(`INSERT INTO public.posting_ai_reviews (job_posting_id, submission_count, policy_version, result) VALUES ($1, 1, '1.0', '{}')`, id)

	for i := 0; i < 2; i++ {
		got, err := svc.Approve(ctx, admin, "admin", id, s.submission(id))
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != domain.PostingStatusOpen || got.RejectRuleIDs == nil || len(got.RejectRuleIDs) != 0 {
			t.Fatalf("approved posting = status %s rules %#v, want open with an empty list", got.Status, got.RejectRuleIDs)
		}
	}
	if stored := s.storedRules(id); len(stored) != 0 {
		t.Fatalf("stored reject_rule_ids = %v, want none", stored)
	}
	rows := s.decisions(id)
	if len(rows) != 1 {
		t.Fatalf("decision rows = %d, want 1", len(rows))
	}
	row := rows[0]
	if row.adminID == nil || *row.adminID != admin || row.decision != "approved" || len(row.ruleIDs) != 0 || row.reason != nil ||
		row.submissionCount != 2 || row.aiReviewID != nil {
		t.Fatalf("decision row = %+v", row)
	}
}

func TestAIReviewIsReturnedOnlyForTheCurrentSubmission(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool)
	reviewer := &scriptedReviewer{}
	svc.SetAIReviewer(reviewer)
	text := "Senior Go engineer."
	admin, id := s.admin(), s.submittedPosting(s.recruiter(), nil, &text)
	s.exec(`UPDATE public.job_postings SET submission_count = 1 WHERE id = $1`, id)
	get := func() domain.ReviewPosting {
		t.Helper()
		got, err := svc.Get(ctx, "admin", id)
		if err != nil {
			t.Fatal(err)
		}
		return got
	}

	if got := get(); got.AIReview != nil {
		t.Fatalf("ai_review = %+v before any review", got.AIReview)
	}
	var returned domain.AIReviewSummary
	for _, summary := range []string{"First.", "Second."} {
		reviewer.summary = summary
		var err error
		if returned, err = svc.ReviewWithAI(ctx, admin, "admin", id, "vi"); err != nil {
			t.Fatal(err)
		}
	}
	review := get().AIReview
	if review == nil || review.Summary != "Second." || review.Language != "vi" || len(review.PolicyChecks) != 1 || len(review.FieldComparison) != 1 {
		t.Fatalf("ai_review = %+v, want the latest review", review)
	}
	if !review.CreatedAt.Equal(returned.CreatedAt) || time.Since(review.CreatedAt) > time.Minute {
		t.Fatalf("created_at = %s, returned as %s", review.CreatedAt, returned.CreatedAt)
	}
	var requestedBy uuid.UUID
	var version string
	if err := pool.QueryRow(ctx, `SELECT requested_by, policy_version FROM public.posting_ai_reviews WHERE job_posting_id = $1 LIMIT 1`, id).Scan(&requestedBy, &version); err != nil {
		t.Fatal(err)
	}
	if requestedBy != admin || version != postingpolicy.Version() {
		t.Fatalf("stored requested_by=%s policy_version=%q", requestedBy, version)
	}

	s.resubmit(id)
	if got := get(); got.AIReview != nil {
		t.Fatalf("the resubmitted posting still shows %q", got.AIReview.Summary)
	}

	// A stored result this version cannot read must not keep the Admin from opening the posting.
	for _, result := range []string{`"text"`, `{}`, `{"recommendation":"needs_review","consistency":{"status":"pass"}}`} {
		s.exec(`INSERT INTO public.posting_ai_reviews (job_posting_id, submission_count, policy_version, result) VALUES ($1, 2, '0.1', $2)`, id, result)
		if got := get(); got.AIReview != nil {
			t.Fatalf("result %s was returned as %+v", result, got.AIReview)
		}
	}
}

func TestLastRejectRulesSurviveAResubmission(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool)
	text := "Senior Go engineer."
	admin, id := s.admin(), s.submittedPosting(s.recruiter(), nil, &text)
	s.exec(`UPDATE public.job_postings SET submission_count = 1, salary_currency = 'USD', policy_accepted_version = '1.0', policy_accepted_at = now() WHERE id = $1`, id)

	got, err := svc.Get(ctx, "admin", id)
	if err != nil {
		t.Fatal(err)
	}
	// Never nil: the API returns [] and not null.
	if got.RejectRuleIDs == nil || got.LastRejectRuleIDs == nil || len(got.RejectRuleIDs)+len(got.LastRejectRuleIDs) != 0 {
		t.Fatalf("rules before any rejection = %#v and %#v", got.RejectRuleIDs, got.LastRejectRuleIDs)
	}
	if got.SalaryCurrency != "USD" || got.PolicyAcceptedVersion == nil || *got.PolicyAcceptedVersion != "1.0" || got.PolicyAcceptedAt == nil {
		t.Fatalf("currency=%q accepted version=%v at=%v", got.SalaryCurrency, got.PolicyAcceptedVersion, got.PolicyAcceptedAt)
	}

	for _, rules := range [][]string{{"JP-01"}, {"JP-08", "JP-10"}} {
		if _, err := svc.Reject(ctx, admin, "admin", id, s.submission(id), "Not clear", rules); err != nil {
			t.Fatal(err)
		}
		s.resubmit(id)
		got, err := svc.Get(ctx, "admin", id)
		if err != nil {
			t.Fatal(err)
		}
		if len(got.RejectRuleIDs) != 0 || !slices.Equal(got.LastRejectRuleIDs, rules) || !got.IsResubmission {
			t.Fatalf("after resubmission: active %v last %v, want only the last to be %v", got.RejectRuleIDs, got.LastRejectRuleIDs, rules)
		}
	}
	if rows := s.decisions(id); len(rows) != 2 || rows[0].submissionCount != 1 || rows[1].submissionCount != 2 {
		t.Fatalf("decision rows = %+v, want one per submission", rows)
	}
}

// Admins deciding at the same moment: one wins and only the winner is in the history.
func TestConcurrentDecisionsRecordOneRow(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	repo := repository.NewRepository(pool)
	text := "Senior Go engineer."
	recruiter, admins := s.recruiter(), []uuid.UUID{s.admin(), s.admin()}
	reason := "Not clear"
	for round := 0; round < 5; round++ {
		id := s.submittedPosting(recruiter, nil, &text)
		decisions := []domain.Decision{
			// An approval stores no reason and no rules, even when it is handed some.
			{AdminID: admins[0], Status: domain.PostingStatusOpen, Reason: &reason, RuleIDs: []string{"JP-08"}},
			{AdminID: admins[1], Status: domain.PostingStatusRejected, Reason: &reason, RuleIDs: []string{"JP-08"}},
		}
		results := make([]error, len(decisions))
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i, decision := range decisions {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				results[i] = repo.Decide(ctx, id, decision)
			}()
		}
		close(start)
		wg.Wait()
		winner := slices.IndexFunc(results, func(err error) bool { return err == nil })
		if winner < 0 || !errors.Is(results[1-winner], domain.ErrNotPending) {
			t.Fatalf("round %d: results = %v, want one winner", round, results)
		}
		rows := s.decisions(id)
		if len(rows) != 1 || rows[0].adminID == nil || *rows[0].adminID != admins[winner] {
			t.Fatalf("round %d: decision rows = %+v, want only the one of admin %d", round, rows, winner)
		}
		if approved := winner == 0; approved != (rows[0].reason == nil) || approved != (len(rows[0].ruleIDs) == 0) {
			t.Fatalf("round %d: decision row = %+v", round, rows[0])
		}
	}
}
