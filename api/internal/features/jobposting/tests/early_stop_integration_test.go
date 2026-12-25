//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// The early stop is stored per posting and bounded by its core question count: an edit is checked against
// the bank as it stands, and submission checks it again, since the bank can still change before review.
// -1 (off) is always accepted.
func TestTheEarlyStopIsBoundedByTheCoreQuestionCount(t *testing.T) {
	ctx, f := newFixture(t)
	id := f.create(t, ctx, "Early stop")
	setRun := func(run *int32) error {
		return f.repo.Update(ctx, f.recruiter, id, domain.Edit{EarlyStopRun: domain.Int32Change{Present: true, Value: run}}, nil)
	}

	// Before the bank exists only the largest bank bounds the run (this posting has no target).
	if err := setRun(ptr(int32(40))); err != nil {
		t.Fatalf("run before the bank: %v", err)
	}
	if got, err := f.repo.Get(ctx, f.recruiter, id); err != nil || got.EarlyStopRun == nil || *got.EarlyStopRun != 40 {
		t.Fatalf("stored run = %v, %v", got.EarlyStopRun, err)
	}
	// With a target, the target bounds it: lowering the target under the run is refused, and so is a longer run.
	target := func(n int32) error {
		return f.repo.Update(ctx, f.recruiter, id, domain.Edit{TargetQuestionCount: domain.Int32Change{Present: true, Value: &n}}, nil)
	}
	if err := target(20); codeOf(err) != apperror.CodeJobPostingEarlyStopRun {
		t.Fatalf("target under the run: %v", err)
	}
	if err := target(40); err != nil {
		t.Fatalf("target equal to the run: %v", err)
	}
	if err := setRun(ptr(int32(41))); codeOf(err) != apperror.CodeJobPostingEarlyStopRun {
		t.Fatalf("run over the target: %v", err)
	}
	// Cleared again, so the bank below is generated at its default size.
	if err := f.repo.Update(ctx, f.recruiter, id, domain.Edit{TargetQuestionCount: domain.Int32Change{Present: true}}, nil); err != nil {
		t.Fatalf("clear the target: %v", err)
	}

	svc := deliveryService(t, f, 5, alwaysGenerate)
	generated, err := svc.Generate(ctx, f.recruiter, "recruiter", id)
	if err != nil || len(generated.Questions) != 5 {
		t.Fatalf("generate: questions=%d err=%v", len(generated.Questions), err)
	}

	// The run of 40 no longer fits a bank of 5: the posting cannot go to review.
	if err := f.repo.Submit(ctx, f.recruiter, id, postingpolicy.Version()); codeOf(err) != apperror.CodeJobPostingEarlyStopRun {
		t.Fatalf("submit with a run longer than the bank: %v", err)
	}
	if fields := apperror.FieldsOf(f.repo.Submit(ctx, f.recruiter, id, postingpolicy.Version())); len(fields) != 1 || fields[0].Params["max"] != 5 {
		t.Fatalf("submit refusal fields = %+v, want max 5", fields)
	}
	// An edit is checked against the bank as it stands.
	if err := setRun(ptr(int32(6))); codeOf(err) != apperror.CodeJobPostingEarlyStopRun {
		t.Fatalf("edit to a run longer than the bank: %v", err)
	}
	if err := setRun(ptr(int32(5))); err != nil {
		t.Fatalf("edit to the core question count: %v", err)
	}
	if err := f.repo.Submit(ctx, f.recruiter, id, postingpolicy.Version()); err != nil {
		t.Fatalf("submit with a run equal to the bank: %v", err)
	}

	// Off and the default are always accepted.
	for _, run := range []*int32{ptr(domain.EarlyStopDisabled), nil} {
		if err := setRun(run); err != nil {
			t.Fatalf("edit to %v: %v", run, err)
		}
		if err := f.repo.Submit(ctx, f.recruiter, id, postingpolicy.Version()); err != nil {
			t.Fatalf("submit with %v: %v", run, err)
		}
	}

	// The database refuses what the API never writes.
	if _, err := f.seed.pool.Exec(ctx, `UPDATE public.job_postings SET early_stop_run = 0 WHERE id = $1`, id); err == nil {
		t.Fatal("early_stop_run = 0 was stored")
	}
}
