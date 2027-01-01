package service

import (
	"context"
	"fmt"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// CapacityRepository is the persistence contract of interview capacity. The application Repository
// implements it; it is kept apart from Repository so the CV screening contract stays unchanged.
type CapacityRepository interface {
	GetCapacity(ctx context.Context, recruiterID, postingID uuid.UUID) (domain.CapacityState, error)
	FundCapacity(ctx context.Context, recruiterID, postingID uuid.UUID, slots int32, shownPrice ...int32) (domain.CapacityState, error)
}

// capacityRepository returns the capacity contract of the configured repository.
func (s *Service) capacityRepository() (CapacityRepository, error) {
	repo, ok := s.repository.(CapacityRepository)
	if !ok {
		return nil, apperror.New(apperror.CodeInternal, "interview capacity is not available")
	}
	return repo, nil
}

// GetCapacity reads the interview capacity of one of the Recruiter's own postings: slot, approvals,
// consumed interviews, what is still open for approval and, once closed, the refund.
func (s *Service) GetCapacity(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID) (domain.CapacityState, error) {
	if role != recruiterRole {
		return domain.CapacityState{}, apperror.New(apperror.CodeForbidden, "only recruiters can read interview capacity")
	}
	repo, err := s.capacityRepository()
	if err != nil {
		return domain.CapacityState{}, err
	}
	if s.cache == nil {
		return repo.GetCapacity(ctx, recruiterID, postingID)
	}
	key := fmt.Sprintf("app:cap:%s:%s:e%d:p%d",
		recruiterID.String(),
		postingID.String(),
		s.cache.Epoch(cache.NSApplicationsPosting(postingID)),
		s.cache.Epoch(cache.NSPosting(postingID)),
	)
	return cache.GetOrLoad(ctx, s.cache, key, 30*time.Second, func(loadCtx context.Context) (domain.CapacityState, error) {
		return repo.GetCapacity(loadCtx, recruiterID, postingID)
	})
}

// FundCapacity buys interview slots for one of the Recruiter's own open postings. The client sends
// only the slot count; the price is domain.PricePerInterviewSlot (KTD8). Funding is one-time: the
// repository answers a repeat with the same count with the current state.
func (s *Service) FundCapacity(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, slots int32, shownPrice ...int32) (domain.CapacityState, error) {
	if role != recruiterRole {
		return domain.CapacityState{}, apperror.New(apperror.CodeForbidden, "only recruiters can fund interview capacity")
	}
	if err := domain.ValidateSlots(slots); err != nil {
		return domain.CapacityState{}, err
	}
	repo, err := s.capacityRepository()
	if err != nil {
		return domain.CapacityState{}, err
	}
	state, err := repo.FundCapacity(ctx, recruiterID, postingID, slots, shownPrice...)
	if err != nil {
		// The capacity read is cached; drop it so the screen reloads the price that was just applied.
		if s.cache != nil && apperror.IsCode(err, apperror.CodePriceChanged) {
			s.cache.Bump(cache.NSPosting(postingID))
		}
		return domain.CapacityState{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSJobBoard(),
			cache.NSApplicationsPosting(postingID),
			cache.NSPosting(postingID),
			cache.NSJobPostingOwner(recruiterID),
			cache.NSRecruiterOverview(recruiterID),
		)
	}
	return state, nil
}
