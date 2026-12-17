package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/google/uuid"
)

// A lock must drop every cached session check, so no request is served from before it.
func TestLockDropsCachedSessions(t *testing.T) {
	_, repo, auth, _ := fixture()
	store := cache.NewMemoryStore(16)
	defer store.Stop()
	svc := New(repo, auth)
	svc.SetCache(store)
	before := store.Epoch(cache.NSSessions())
	if _, err := svc.SetLock(context.Background(), uuid.Nil, "cookie", repo.account.ID, true, domain.LockRequest{Reason: "Reason"}); err != nil {
		t.Fatal(err)
	}
	if store.Epoch(cache.NSSessions()) == before {
		t.Fatal("cached sessions survived the lock")
	}
}
