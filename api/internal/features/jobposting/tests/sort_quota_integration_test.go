//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// A recruiter can order the list by date or title, so an old posting is found without paging to the end.
func TestListSortOrders(t *testing.T) {
	ctx, f := newFixture(t)
	older := f.create(t, ctx, "Beta role")
	newer := f.create(t, ctx, "Alpha role")
	// A trigger stamps updated_at on every update, so make the order explicit: the older posting is created long
	// ago and updated first, the newer one is touched afterwards.
	f.seed.exec(`UPDATE job_postings SET created_at = now() - interval '400 days' WHERE id=$1`, older)
	f.seed.exec(`UPDATE job_postings SET title = title WHERE id=$1`, newer)

	titles := func(sort string) []string {
		t.Helper()
		items, _, err := f.repo.List(ctx, f.recruiter, domain.ListFilter{Sort: sort, Limit: 10})
		if err != nil {
			t.Fatalf("sort %q: %v", sort, err)
		}
		out := make([]string, 0, len(items))
		for _, it := range items {
			out = append(out, it.Title)
		}
		return out
	}
	for sort, want := range map[string][]string{
		"":             {"Alpha role", "Beta role"},
		"updated_desc": {"Alpha role", "Beta role"},
		"updated_asc":  {"Beta role", "Alpha role"},
		"created_asc":  {"Beta role", "Alpha role"},
		"created_desc": {"Alpha role", "Beta role"},
		"title_asc":    {"Alpha role", "Beta role"},
		"title_desc":   {"Beta role", "Alpha role"},
	} {
		got := titles(sort)
		if len(got) != len(want) || got[0] != want[0] || got[1] != want[1] {
			t.Errorf("sort %q = %v, want %v", sort, got, want)
		}
	}
}

// At the limit a new posting is refused with its own code, and the quota reports the same numbers.
func TestPostingLimitHasItsOwnError(t *testing.T) {
	ctx, f := newFixture(t)
	f.create(t, ctx, "One")
	f.seed.exec(`INSERT INTO public.user_configs (user_id, max_active_job_postings) VALUES ($1, 1)
		ON CONFLICT (user_id) DO UPDATE SET max_active_job_postings = 1`, f.recruiter)
	f.seed.later(`DELETE FROM public.user_configs WHERE user_id = $1`, f.recruiter)

	quota, err := f.repo.Quota(ctx, f.recruiter)
	if err != nil || quota.Active != 1 || quota.Limit != 1 {
		t.Fatalf("quota = %+v, %v", quota, err)
	}
	_, err = f.repo.Create(ctx, f.recruiter, domain.NewPosting{ContentPath: f.grant(t, ctx, f.recruiter), CreateInput: domain.CreateInput{
		Title: "Two", RawText: "JD", SeniorityLevel: domain.Senior, RequiredAvatarID: f.avatar, RequiredVoiceID: f.voice,
		Requirements: []domain.PostingRequirement{{Name: "Go", Target: "programming_language", Type: domain.Required}},
	}})
	if !apperror.IsCode(err, apperror.CodeJobPostingLimitReached) {
		t.Fatalf("want JOB_POSTING_LIMIT_REACHED, got %v", err)
	}
}
