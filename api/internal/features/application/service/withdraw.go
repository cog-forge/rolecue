package service

import (
	"context"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// WithdrawRepository is implemented by the Postgres repository.
type WithdrawRepository interface {
	WithdrawApplication(ctx context.Context, candidateID, applicationID uuid.UUID) (recruiterID, postingID uuid.UUID, err error)
}

// Withdraw takes the Candidate's own undecided Application back and returns it as it now stands.
func (s *Service) Withdraw(ctx context.Context, candidateID uuid.UUID, role string, applicationID uuid.UUID) (domain.CandidateApplication, error) {
	if role != candidateRole {
		return domain.CandidateApplication{}, apperror.New(apperror.CodeForbidden, "only candidates can withdraw their applications")
	}
	repository, ok := s.repository.(WithdrawRepository)
	if !ok {
		return domain.CandidateApplication{}, apperror.New(apperror.CodeInternal, "withdrawal is not configured")
	}
	recruiterID, postingID, err := repository.WithdrawApplication(ctx, candidateID, applicationID)
	if err != nil {
		return domain.CandidateApplication{}, err
	}
	// The same cached lists a decision changes.
	if s.cache != nil {
		s.cache.Bump(cache.NSApplicationsOwner(recruiterID), cache.NSApplicationsPosting(postingID), cache.NSPosting(postingID),
			cache.NSJobPostingOwner(recruiterID), cache.NSRecruiterOverview(recruiterID), cache.NSAdminOverview())
	}
	return s.GetMine(ctx, candidateID, role, applicationID)
}
