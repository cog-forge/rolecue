package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobboard/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/google/uuid"
)

type fakeSharedRepo struct {
	fakeRepository
	sharedCalls int
	appCalls    int
	apps        map[uuid.UUID]uuid.UUID // candidateID -> applicationID
}

func (f *fakeSharedRepo) GetOpenShared(_ context.Context, id uuid.UUID) (domain.BoardRecord, error) {
	f.sharedCalls++
	f.id = id
	if f.err != nil {
		return domain.BoardRecord{}, f.err
	}
	rec := f.record
	rec.AlreadyApplied = false
	rec.ApplicationID = nil
	return rec, nil
}

func (f *fakeSharedRepo) GetCandidateApplicationID(_ context.Context, candidateID, _ uuid.UUID) (*uuid.UUID, error) {
	f.appCalls++
	if appID, ok := f.apps[candidateID]; ok {
		id := appID
		return &id, nil
	}
	return nil, nil
}

func TestGetSharedCacheCrossCandidateIsolation(t *testing.T) {
	store := cache.NewMemoryStore(128)
	defer store.Stop()

	candA, candB, candC := uuid.New(), uuid.New(), uuid.New()
	appA, appC := uuid.New(), uuid.New()
	rec := openRecord(ptr("Shared JD content"))

	repo := &fakeSharedRepo{
		fakeRepository: fakeRepository{record: rec},
		apps: map[uuid.UUID]uuid.UUID{
			candA: appA,
			candC: appC,
		},
	}
	svc, err := New(repo, &fakeTexts{})
	if err != nil {
		t.Fatal(err)
	}
	svc.SetCache(store)

	gotA, err := svc.Get(context.Background(), candA, "candidate", rec.ID)
	if err != nil {
		t.Fatalf("candA Get failed: %v", err)
	}
	if !gotA.AlreadyApplied || gotA.ApplicationID == nil || *gotA.ApplicationID != appA {
		t.Fatalf("candA got AlreadyApplied=%v AppID=%v, want true/%s", gotA.AlreadyApplied, gotA.ApplicationID, appA)
	}

	gotB, err := svc.Get(context.Background(), candB, "candidate", rec.ID)
	if err != nil {
		t.Fatalf("candB Get failed: %v", err)
	}
	if gotB.AlreadyApplied || gotB.ApplicationID != nil {
		t.Fatalf("cross-candidate leak! candB got AlreadyApplied=%v AppID=%v, want false/nil", gotB.AlreadyApplied, gotB.ApplicationID)
	}

	gotC, err := svc.Get(context.Background(), candC, "candidate", rec.ID)
	if err != nil {
		t.Fatalf("candC Get failed: %v", err)
	}
	if !gotC.AlreadyApplied || gotC.ApplicationID == nil || *gotC.ApplicationID != appC {
		t.Fatalf("candC got AlreadyApplied=%v AppID=%v, want true/%s", gotC.AlreadyApplied, gotC.ApplicationID, appC)
	}

	if repo.sharedCalls != 1 {
		t.Fatalf("GetOpenShared called %d times, want 1 (cache hit for B and C)", repo.sharedCalls)
	}
	if repo.appCalls != 3 {
		t.Fatalf("GetCandidateApplicationID called %d times, want 3", repo.appCalls)
	}

	// Bumping NSJobBoard invalidates the shared body while preserving per-candidate isolation.
	store.Bump(cache.NSJobBoard())
	if _, err := svc.Get(context.Background(), candB, "candidate", rec.ID); err != nil {
		t.Fatalf("post-bump Get failed: %v", err)
	}
	if repo.sharedCalls != 2 {
		t.Fatalf("GetOpenShared called %d times after bump, want 2", repo.sharedCalls)
	}
}

func TestListCacheHitAndInvalidation(t *testing.T) {
	store := cache.NewMemoryStore(128)
	defer store.Stop()

	repo := &fakeRepository{
		items: []domain.BoardPosting{{ID: uuid.New(), Title: "Go Engineer"}},
		total: 1,
	}
	svc := newService(t, repo, nil)
	svc.SetCache(store)

	filter := domain.BoardFilter{Limit: 20, Offset: 0}
	if _, _, err := svc.List(context.Background(), "candidate", filter); err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.List(context.Background(), "candidate", filter); err != nil {
		t.Fatal(err)
	}
	if repo.calls != 1 {
		t.Fatalf("ListOpen called %d times, want 1 (cached)", repo.calls)
	}

	store.Bump(cache.NSJobBoard())
	if _, _, err := svc.List(context.Background(), "candidate", filter); err != nil {
		t.Fatal(err)
	}
	if repo.calls != 2 {
		t.Fatalf("ListOpen called %d times after bump, want 2", repo.calls)
	}

	// The currency is part of the key: a list of one currency is never served for the other.
	for _, currency := range []string{"USD", "VND"} {
		filter.SalaryCurrency = &currency
		if _, _, err := svc.List(context.Background(), "candidate", filter); err != nil {
			t.Fatal(err)
		}
		if got := repo.filter.SalaryCurrency; got == nil || *got != currency {
			t.Fatalf("%s list was served from another filter's cache", currency)
		}
	}
}
