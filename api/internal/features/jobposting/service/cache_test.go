package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/google/uuid"
)

func TestJobPostingCacheHitAndWriteInvalidation(t *testing.T) {
	store := cache.NewMemoryStore(128)
	defer store.Stop()

	recruiterID := uuid.New()
	postingID := uuid.New()
	stored := "Senior Go JD"
	repo := &fakeRepository{
		record: domain.Record{
			ContentPath: "doc-1",
			StoredText:  &stored,
			JobPosting: domain.JobPosting{
				ID:     postingID,
				Title:  "Initial Title",
				Status: domain.StatusPending,
			},
		},
	}
	svc := newService(t, repo, newStore())
	svc.SetCache(store)

	// Get hits cache on second call.
	p1, err := svc.Get(context.Background(), recruiterID, recruiterRole, postingID)
	if err != nil {
		t.Fatal(err)
	}
	p2, err := svc.Get(context.Background(), recruiterID, recruiterRole, postingID)
	if err != nil {
		t.Fatal(err)
	}
	if p1.Title != "Initial Title" || p2.Title != "Initial Title" {
		t.Fatalf("unexpected titles: %q, %q", p1.Title, p2.Title)
	}
	if repo.getCalls != 1 {
		t.Fatalf("Get called repo %d times, want 1 (cache hit)", repo.getCalls)
	}

	// List hits cache on second call.
	filter := domain.ListFilter{Limit: 20, Offset: 0}
	if _, _, err := svc.List(context.Background(), recruiterID, recruiterRole, filter); err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.List(context.Background(), recruiterID, recruiterRole, filter); err != nil {
		t.Fatal(err)
	}
	if repo.listCalls != 1 {
		t.Fatalf("List called repo %d times, want 1 (cache hit)", repo.listCalls)
	}

	// Update bumps epochs BEFORE s.read(), so read-your-own-writes sees fresh state and List misses.
	modEpochBefore := store.Epoch(cache.NSModeration())
	newTitle := "Updated Title"
	repo.record.Title = newTitle
	updated, err := svc.Update(context.Background(), recruiterID, recruiterRole, postingID, domain.Edit{
		Title: domain.StringChange{Present: true, Value: &newTitle},
	})
	if err != nil {
		t.Fatal(err)
	}
	if updated.Title != newTitle {
		t.Fatalf("Update returned stale title %q, want %q", updated.Title, newTitle)
	}
	if repo.getCalls != 2 {
		t.Fatalf("post-Update s.read() should have bypassed stale cache: getCalls=%d, want 2", repo.getCalls)
	}
	if store.Epoch(cache.NSModeration()) == modEpochBefore {
		t.Fatal("Update did not bump NSModeration")
	}

	if _, _, err := svc.List(context.Background(), recruiterID, recruiterRole, filter); err != nil {
		t.Fatal(err)
	}
	if repo.listCalls != 2 {
		t.Fatalf("List after Update should miss cache: listCalls=%d, want 2", repo.listCalls)
	}
}
