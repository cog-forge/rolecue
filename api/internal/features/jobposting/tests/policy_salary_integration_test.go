//go:build integration

package tests

import (
	"context"
	"reflect"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type acceptance struct {
	at        *time.Time
	version   *string
	submitted bool
}

func (f fixture) acceptance(t *testing.T, ctx context.Context, id uuid.UUID) acceptance {
	t.Helper()
	var got acceptance
	if err := f.seed.pool.QueryRow(ctx, `SELECT policy_accepted_at, policy_accepted_version, review_submitted
		FROM public.job_postings WHERE id = $1`, id).Scan(&got.at, &got.version, &got.submitted); err != nil {
		t.Fatal(err)
	}
	return got
}

// ready creates a posting with a generated bank: only the policy and the salary can still refuse it.
func (f fixture) ready(t *testing.T, ctx context.Context, title string) uuid.UUID {
	t.Helper()
	id := f.create(t, ctx, title)
	if _, err := deliveryService(t, f, 1, alwaysGenerate).Generate(ctx, f.recruiter, "recruiter", id); err != nil {
		t.Fatal(err)
	}
	return id
}

func TestSubmitStoresTheAcceptedPolicyVersion(t *testing.T) {
	ctx, f := newFixture(t)
	id := f.ready(t, ctx, "Policy acceptance")

	for _, version := range []string{"", "0.9"} {
		if err := f.repo.Submit(ctx, f.recruiter, id, version); codeOf(err) != apperror.CodeJobPostingPolicyNotAccepted {
			t.Fatalf("submit with version %q: %v", version, err)
		}
	}
	if got := f.acceptance(t, ctx, id); got.at != nil || got.version != nil || got.submitted {
		t.Fatalf("a refused submission was stored: %+v", got)
	}
	// Someone else's posting stays not found, whatever version is sent.
	other := f.seed.user("recruiter")
	for _, version := range []string{"", postingpolicy.Version()} {
		if err := f.repo.Submit(ctx, other, id, version); codeOf(err) != apperror.CodeJobPostingNotFound {
			t.Fatalf("submit by another recruiter with version %q: %v", version, err)
		}
	}

	if err := f.repo.Submit(ctx, f.recruiter, id, postingpolicy.Version()); err != nil {
		t.Fatal(err)
	}
	first := f.acceptance(t, ctx, id)
	if first.at == nil || first.version == nil || *first.version != postingpolicy.Version() || !first.submitted {
		t.Fatalf("acceptance = %+v", first)
	}
	// Repeating a submission that reached the queue succeeds and keeps the first acceptance.
	if err := f.repo.Submit(ctx, f.recruiter, id, postingpolicy.Version()); err != nil {
		t.Fatalf("repeated submit: %v", err)
	}
	if again := f.acceptance(t, ctx, id); !again.at.Equal(*first.at) {
		t.Fatalf("the repeat moved the acceptance from %v to %v", first.at, again.at)
	}
}

func TestResubmitRenewsTheAcceptanceAndClearsTheCitedRules(t *testing.T) {
	ctx, f := newFixture(t)
	id := f.ready(t, ctx, "Rejected with rules")
	f.seed.exec(`UPDATE public.job_postings SET status = 'rejected', review_submitted = true, reject_reason = 'Remove the phone number',
		reject_rule_ids = '{JP-10,JP-02}', policy_accepted_at = now() - interval '1 day', policy_accepted_version = '0.9' WHERE id = $1`, id)

	got, err := f.repo.Get(ctx, f.recruiter, id)
	if err != nil || !reflect.DeepEqual(got.RejectRuleIDs, []string{"JP-10", "JP-02"}) {
		t.Fatalf("reject rules = %v, %v", got.RejectRuleIDs, err)
	}
	if err := f.repo.Resubmit(ctx, f.recruiter, id, "0.9"); codeOf(err) != apperror.CodeJobPostingPolicyNotAccepted {
		t.Fatalf("resubmit with the old version: %v", err)
	}
	if got, err = f.repo.Get(ctx, f.recruiter, id); err != nil || got.Status != domain.StatusRejected || len(got.RejectRuleIDs) != 2 {
		t.Fatalf("a refused resubmission changed the posting: %s %v, %v", got.Status, got.RejectRuleIDs, err)
	}
	if err := f.repo.Resubmit(ctx, f.recruiter, id, postingpolicy.Version()); err != nil {
		t.Fatal(err)
	}
	if got, err = f.repo.Get(ctx, f.recruiter, id); err != nil || got.Status != domain.StatusPending || got.RejectReason != nil ||
		got.RejectRuleIDs == nil || len(got.RejectRuleIDs) != 0 {
		t.Fatalf("after resubmit: %s reason=%v rules=%#v, %v", got.Status, got.RejectReason, got.RejectRuleIDs, err)
	}
	stored := f.acceptance(t, ctx, id)
	if stored.version == nil || *stored.version != postingpolicy.Version() || time.Since(*stored.at) > time.Hour {
		t.Fatalf("acceptance = %+v, want the current version accepted now", stored)
	}
}

// A posting created before salaries were required stays editable but cannot be submitted without one.
func TestSubmissionNeedsASalary(t *testing.T) {
	ctx, f := newFixture(t)
	id := f.ready(t, ctx, "No salary")
	version := postingpolicy.Version()
	required := func(field string) apperror.FieldIssue { return apperror.Field(field, apperror.ReasonRequired) }

	f.seed.exec(`UPDATE public.job_postings SET salary_min = NULL, salary_max = NULL WHERE id = $1`, id)
	if err := f.repo.Update(ctx, f.recruiter, id, domain.Edit{Title: domain.StringChange{Present: true, Value: ptr("Still no salary")}}, nil); err != nil {
		t.Fatalf("edit another field: %v", err)
	}
	err := f.repo.Submit(ctx, f.recruiter, id, version)
	if codeOf(err) != apperror.CodeValidation || !reflect.DeepEqual(apperror.FieldsOf(err), []apperror.FieldIssue{required("salary_min"), required("salary_max")}) {
		t.Fatalf("submit without a salary: %v %+v", err, apperror.FieldsOf(err))
	}
	if got := f.acceptance(t, ctx, id); got.at != nil || got.submitted {
		t.Fatalf("a refused submission was stored: %+v", got)
	}

	f.seed.exec(`UPDATE public.job_postings SET status = 'rejected', reject_reason = 'Add a salary', salary_min = 1000 WHERE id = $1`, id)
	err = f.repo.Resubmit(ctx, f.recruiter, id, version)
	if codeOf(err) != apperror.CodeValidation || !reflect.DeepEqual(apperror.FieldsOf(err), []apperror.FieldIssue{required("salary_max")}) {
		t.Fatalf("resubmit without a maximum: %v %+v", err, apperror.FieldsOf(err))
	}
	if err := f.repo.Update(ctx, f.recruiter, id, domain.Edit{SalaryMax: domain.Int32Change{Present: true, Value: ptr(int32(2000))}}, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.repo.Resubmit(ctx, f.recruiter, id, version); err != nil {
		t.Fatalf("resubmit with a salary: %v", err)
	}
}
