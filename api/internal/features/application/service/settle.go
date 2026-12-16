package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
)

// TerminalCloseRepository is the system-side terminal close. The Repository implementation provides it; the
// service asserts it at call time.
type TerminalCloseRepository interface {
	EvaluateTerminalClose(ctx context.Context, postingID uuid.UUID) (string, error)
}

// SettlePostings re-applies the terminal close rule to postings that just lost an Application outside the
// screening flow, such as a Candidate who erased their account. A posting that is no longer intake_closed or
// still has a live Application is left unchanged, so a repeat does nothing. A posting that closes refunds its
// unused capacity once and is announced like any other close. It returns the first error after trying every
// posting.
func (s *Service) SettlePostings(ctx context.Context, postingIDs []uuid.UUID) error {
	repository, ok := s.repository.(TerminalCloseRepository)
	if !ok || len(postingIDs) == 0 {
		return nil
	}
	var first error
	for _, postingID := range postingIDs {
		closeCtx, closes := domain.NewCloseLog(ctx)
		if _, err := repository.EvaluateTerminalClose(closeCtx, postingID); err != nil {
			logger.FromContext(ctx).Error("application: terminal close after account erasure failed",
				logger.Op("application.settle_postings"), logger.String("posting_id", postingID.String()), logger.Error(err))
			if first == nil {
				first = err
			}
			continue
		}
		if closed := closes.Closed(); len(closed) > 0 {
			s.bumpClosed(ctx, postingID)
			s.notifyClosed(ctx, closed)
		}
	}
	return first
}

// bumpClosed invalidates the caches a closed posting changes.
func (s *Service) bumpClosed(ctx context.Context, postingID uuid.UUID) {
	if s.cache == nil {
		return
	}
	namespaces := []string{cache.NSJobBoard(), cache.NSPosting(postingID), cache.NSApplicationsPosting(postingID), cache.NSAdminOverview()}
	if scopes, ok := s.repository.(CacheScopeRepository); ok {
		if recruiterID, err := scopes.PostingRecruiterID(context.WithoutCancel(ctx), postingID); err == nil && recruiterID != uuid.Nil {
			namespaces = append(namespaces, cache.NSJobPostingOwner(recruiterID), cache.NSApplicationsOwner(recruiterID), cache.NSRecruiterOverview(recruiterID))
		}
	}
	s.cache.Bump(namespaces...)
}
