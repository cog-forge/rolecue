package service

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// ExpiryRepository is the persistence contract of the auto-reject pass. The Repository implementation
// provides it; the service asserts it at call time.
type ExpiryRepository interface {
	AutoRejectExpired(ctx context.Context, now time.Time) (int, error)
}

// ExpiryIDsRepository is the auto-reject pass that also returns the rejected Applications, so each gets
// its notice (KAN-219). The service prefers it over ExpiryRepository when the Repository provides it.
type ExpiryIDsRepository interface {
	AutoRejectExpiredIDs(ctx context.Context, now time.Time) ([]uuid.UUID, error)
}

// AutoRejectExpired runs one expiry pass at now and returns how many Applications it rejected (KAN-214).
// The pass is idempotent: a second run at the same time rejects nothing new.
func (s *Service) AutoRejectExpired(ctx context.Context, now time.Time) (int, error) {
	ctx, closes := domain.NewCloseLog(ctx)
	if idRepository, ok := s.repository.(ExpiryIDsRepository); ok {
		ids, err := idRepository.AutoRejectExpiredIDs(ctx, now)
		if err != nil {
			return 0, err
		}
		if len(ids) > 0 && s.cache != nil {
			ns := []string{cache.NSAdminOverview(), cache.NSJobBoard()}
			if scopes, ok := s.repository.(CacheScopeRepository); ok {
				lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
				resolved, err := scopes.ApplicationScopes(lookupCtx, ids)
				cancel()
				if err == nil {
					for _, sc := range resolved {
						if sc.PostingID != uuid.Nil {
							ns = append(ns, cache.NSApplicationsPosting(sc.PostingID), cache.NSPosting(sc.PostingID))
						}
						if sc.RecruiterID != uuid.Nil {
							ns = append(ns,
								cache.NSApplicationsOwner(sc.RecruiterID),
								cache.NSJobPostingOwner(sc.RecruiterID),
								cache.NSRecruiterOverview(sc.RecruiterID),
							)
						}
					}
				}
			}
			s.cache.Bump(ns...)
		}
		s.notify(ctx, noticeAutoRejected, ids...)
		s.notifyClosed(ctx, closes.Closed())
		return len(ids), nil
	}
	repository, ok := s.repository.(ExpiryRepository)
	if !ok {
		return 0, apperror.New(apperror.CodeInternal, "application expiry is not configured")
	}
	rejected, err := repository.AutoRejectExpired(ctx, now)
	if err != nil {
		return 0, err
	}
	if rejected > 0 && s.cache != nil {
		s.cache.Bump(cache.NSAdminOverview(), cache.NSJobBoard())
	}
	s.notifyClosed(ctx, closes.Closed())
	return rejected, nil
}
