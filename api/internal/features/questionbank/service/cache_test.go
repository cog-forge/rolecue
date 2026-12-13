package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/google/uuid"
)

type mutableSettings struct {
	vals bizsettings.Values
}

func (m *mutableSettings) Current(context.Context) bizsettings.Values { return m.vals }

func TestQuestionBankCacheHitLiveSizeAndInvalidation(t *testing.T) {
	store := cache.NewMemoryStore(128)
	defer store.Stop()

	recruiterID := uuid.New()
	postingID := uuid.New()
	jdID := uuid.New()
	repo := &fakeRepository{
		posting: domain.Posting{JDID: jdID, Status: "pending"},
		existing: []domain.CoreQuestion{
			{ID: uuid.New(), Content: "Explain Go channels."},
		},
	}
	svc, err := New(repo, &fakeGenerator{}, 0, 10)
	if err != nil {
		t.Fatal(err)
	}
	live := &mutableSettings{vals: bizsettings.Values{QuestionBankSize: 12}}
	svc.SetSettingsSource(live)
	svc.SetCache(store)

	// First List populates cache; second List hits cache.
	b1, err := svc.List(context.Background(), recruiterID, recruiterRole, postingID)
	if err != nil {
		t.Fatal(err)
	}
	if b1.GenerationSize != 12 {
		t.Fatalf("GenerationSize = %d, want 12", b1.GenerationSize)
	}

	// Change live GenerationSize: cached List must still hit cache (listCalls == 1) AND reflect 20 immediately!
	live.vals.QuestionBankSize = 20
	b2, err := svc.List(context.Background(), recruiterID, recruiterRole, postingID)
	if err != nil {
		t.Fatal(err)
	}
	if repo.listCalls != 1 {
		t.Fatalf("ListBank called %d times, want 1 (cache hit)", repo.listCalls)
	}
	if b2.GenerationSize != 20 {
		t.Fatalf("GenerationSize = %d after live settings update, want 20 (0ms staleness)", b2.GenerationSize)
	}

	// Add bumps NSPosting (invalidates List) but not NSQBankOwner.
	qbankEpochBefore := store.Epoch(cache.NSQBankOwner(recruiterID))
	if _, err := svc.Add(context.Background(), recruiterID, recruiterRole, postingID, "Describe context cancellation in Go."); err != nil {
		t.Fatal(err)
	}
	if store.Epoch(cache.NSQBankOwner(recruiterID)) != qbankEpochBefore {
		t.Fatal("Add should not bump NSQBankOwner")
	}
	if _, err := svc.List(context.Background(), recruiterID, recruiterRole, postingID); err != nil {
		t.Fatal(err)
	}
	if repo.listCalls != 2 {
		t.Fatalf("ListBank called %d times after Add, want 2", repo.listCalls)
	}

	// Delete bumps both NSPosting AND NSQBankOwner.
	if err := svc.Delete(context.Background(), recruiterID, recruiterRole, postingID, uuid.New()); err != nil {
		t.Fatal(err)
	}
	if store.Epoch(cache.NSQBankOwner(recruiterID)) == qbankEpochBefore {
		t.Fatal("Delete must bump NSQBankOwner")
	}
	if _, err := svc.List(context.Background(), recruiterID, recruiterRole, postingID); err != nil {
		t.Fatal(err)
	}
	if repo.listCalls != 3 {
		t.Fatalf("ListBank called %d times after Delete, want 3", repo.listCalls)
	}
}
