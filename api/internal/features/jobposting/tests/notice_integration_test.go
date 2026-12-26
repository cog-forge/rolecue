//go:build integration

package tests

import (
	"context"
	"slices"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/google/uuid"
)

func (f fixture) email(t *testing.T, ctx context.Context, user uuid.UUID) string {
	t.Helper()
	var address string
	if err := f.seed.pool.QueryRow(ctx, `SELECT email FROM public.users WHERE id = $1`, user).Scan(&address); err != nil {
		t.Fatal(err)
	}
	return address
}

// Only the call that really sent the posting to the Admin queue reports a change; the repeat is accepted and
// reports none, so the Admins are told once.
func TestSubmitChangedReportsOnlyTheCallThatSentThePosting(t *testing.T) {
	ctx, f := newFixture(t)
	id := f.create(t, ctx, "Notice posting")
	svc := deliveryService(t, f, 1, alwaysGenerate)
	if _, err := svc.Generate(ctx, f.recruiter, "recruiter", id); err != nil {
		t.Fatal(err)
	}

	first, err := f.repo.SubmitChanged(ctx, f.recruiter, id, postingpolicy.Version())
	if err != nil || !first {
		t.Fatalf("first submit = %v, %v; want true", first, err)
	}
	second, err := f.repo.SubmitChanged(ctx, f.recruiter, id, postingpolicy.Version())
	if err != nil || second {
		t.Fatalf("repeated submit = %v, %v; want false", second, err)
	}
}

func TestSubmissionNoticeNamesThePostingAndTheAdminsWhoCanReviewIt(t *testing.T) {
	ctx, f := newFixture(t)
	id := f.create(t, ctx, "Notice posting")
	active := f.seed.user("admin")
	unverified := f.seed.user("admin")
	locked := f.seed.user("admin")
	f.seed.exec(`UPDATE public.users SET email_verified = false WHERE id = $1`, unverified)
	f.seed.exec(`UPDATE public.users SET is_locked = true WHERE id = $1`, locked)

	notice, err := f.repo.SubmissionNotice(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if notice.Title != "Notice posting" || notice.RecruiterName == "" {
		t.Fatalf("notice = %+v", notice)
	}
	if !slices.Contains(notice.AdminEmails, f.email(t, ctx, active)) {
		t.Fatalf("admin %s is missing from %v", f.email(t, ctx, active), notice.AdminEmails)
	}
	for name, user := range map[string]uuid.UUID{"unverified": unverified, "locked": locked} {
		if slices.Contains(notice.AdminEmails, f.email(t, ctx, user)) {
			t.Errorf("the %s admin must not be emailed", name)
		}
	}
}
