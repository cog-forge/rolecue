package service

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
)

func cachedVerifierFor(t *testing.T, handler http.HandlerFunc) (*CachedVerifier, *cache.MemoryStore) {
	t.Helper()
	inner, _ := verifierFor(t, handler)
	store := cache.NewMemoryStore(64)
	t.Cleanup(store.Stop)
	return NewCachedVerifier(inner, store), store
}

func sessionBody(id uuid.UUID, expires time.Time) string {
	return fmt.Sprintf(`{"user":{"id":%q},"session":{"id":%q,"userId":%q,"expiresAt":%q}}`, id, uuid.New(), id, expires.UTC().Format(time.RFC3339Nano))
}

func TestCachedVerifierAsksOnceUntilTheCacheIsDropped(t *testing.T) {
	id := uuid.New()
	var calls atomic.Int32
	v, store := cachedVerifierFor(t, func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		http.SetCookie(w, &http.Cookie{Name: "rolecue.session_token", Value: "refreshed", Path: "/", Domain: "example.test", HttpOnly: true, SameSite: http.SameSiteLaxMode})
		_, _ = fmt.Fprint(w, sessionBody(id, time.Now().Add(time.Hour)))
	})
	var group sync.WaitGroup
	var cookies atomic.Int32
	for range 8 {
		group.Go(func() {
			got, err := v.Verify(context.Background(), verifierRequest())
			if err != nil || got.UserID != id {
				t.Errorf("verify: id=%s err=%v", got.UserID, err)
			}
			cookies.Add(int32(len(got.SetCookies)))
		})
	}
	group.Wait()
	if calls.Load() != 1 || cookies.Load() != 1 {
		t.Fatalf("calls=%d cookies=%d, want one call and the refreshed cookie once", calls.Load(), cookies.Load())
	}

	// Another session is not served from this one's entry.
	other := verifierRequest()
	other.Header.Set("Cookie", "rolecue.session_token=someone-else")
	if _, err := v.Verify(context.Background(), other); err != nil || calls.Load() != 2 {
		t.Fatalf("second session: calls=%d err=%v", calls.Load(), err)
	}

	store.Bump(cache.NSSessions())
	if _, err := v.Verify(context.Background(), verifierRequest()); err != nil || calls.Load() != 3 {
		t.Fatalf("after a lock: calls=%d err=%v", calls.Load(), err)
	}
}

func TestCachedVerifierNeverCachesARefusalOrAnExpiredSession(t *testing.T) {
	var calls atomic.Int32
	v, _ := cachedVerifierFor(t, func(w http.ResponseWriter, _ *http.Request) {
		if calls.Add(1) <= 2 {
			http.SetCookie(w, &http.Cookie{Name: "rolecue.session_token", Value: "", Path: "/", Domain: "example.test", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: -1})
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = fmt.Fprint(w, sessionBody(uuid.New(), time.Now().Add(200*time.Millisecond)))
	})
	for range 2 {
		got, err := v.Verify(context.Background(), verifierRequest())
		if !errors.Is(err, domain.ErrInvalidSession) || len(got.SetCookies) != 1 {
			t.Fatalf("refusal: cookies=%d err=%v", len(got.SetCookies), err)
		}
	}
	if _, err := v.Verify(context.Background(), verifierRequest()); err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond)
	// Inside the cache window but past the session's end: the auth service is asked again.
	if _, err := v.Verify(context.Background(), verifierRequest()); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 4 {
		t.Fatalf("calls=%d, want the expired entry to be checked again", calls.Load())
	}
}
