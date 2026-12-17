package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
)

// SessionCacheTTL bounds how long a revocation made directly at the auth service (a password reset, or a
// copied cookie used after sign-out) can go unnoticed. The browser that signs out drops its cookie at once,
// a lock made through this API drops every cached session, and the account row is still read per request.
const SessionCacheTTL = 5 * time.Second

// CachedVerifier reuses a successful session check for a few seconds, so one page's burst of requests costs
// one call to the auth service. Failures are never cached.
type CachedVerifier struct {
	next  *HTTPVerifier
	store cache.Store
}

// NewCachedVerifier caches next's answers in store.
func NewCachedVerifier(next *HTTPVerifier, store cache.Store) *CachedVerifier {
	return &CachedVerifier{next: next, store: store}
}

type cachedSession struct {
	userID    uuid.UUID
	expiresAt time.Time
	cookies   []string
	// cookiesSent keeps a refreshed Set-Cookie from being replayed by later cache hits.
	cookiesSent atomic.Bool
}

// rejectedSession carries the cookies of a refusal (the auth service clears a dead session) through the cache.
type rejectedSession struct {
	err     error
	cookies []string
}

func (r *rejectedSession) Error() string { return r.err.Error() }
func (r *rejectedSession) Unwrap() error { return r.err }

// Verify implements SessionVerifier.
func (v *CachedVerifier) Verify(ctx context.Context, incoming *http.Request) (VerifiedSession, error) {
	cookies := v.next.sessionCookies(incoming)
	if !hasSessionToken(cookies) {
		return v.next.verify(ctx, cookies)
	}
	hash := sha256.New()
	for _, cookie := range cookies {
		// Cookie names and values cannot contain a NUL, so the pairs cannot run into each other.
		_, _ = fmt.Fprintf(hash, "%s\x00%s\x00", cookie.Name, cookie.Value)
	}
	// The epoch is read before the check, so an answer still in flight when the cache is dropped is
	// stored under the old epoch and never read.
	key := fmt.Sprintf("auth:session:%d:%s", v.store.Epoch(cache.NSSessions()), hex.EncodeToString(hash.Sum(nil)))
	session, err := cache.GetOrLoad(ctx, v.store, key, SessionCacheTTL, func(loadCtx context.Context) (*cachedSession, error) {
		verified, err := v.next.verify(loadCtx, cookies)
		if err != nil {
			return nil, &rejectedSession{err: err, cookies: verified.SetCookies}
		}
		return &cachedSession{userID: verified.UserID, expiresAt: verified.ExpiresAt, cookies: verified.SetCookies}, nil
	})
	if err != nil {
		var rejected *rejectedSession
		if errors.As(err, &rejected) {
			return VerifiedSession{SetCookies: rejected.cookies}, rejected.err
		}
		// The caller gave up while waiting.
		return VerifiedSession{}, fmt.Errorf("%w: %w", domain.ErrUnavailable, err)
	}
	// A session that ends inside the cache window must not outlive its expiry.
	if !session.expiresAt.After(time.Now()) {
		return v.next.verify(ctx, cookies)
	}
	result := VerifiedSession{UserID: session.userID, ExpiresAt: session.expiresAt}
	if session.cookiesSent.CompareAndSwap(false, true) {
		result.SetCookies = session.cookies
	}
	return result, nil
}
