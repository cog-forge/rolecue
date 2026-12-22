package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// PracticePriceRepository resolves one Candidate's practice price. The interview repository implements it.
type PracticePriceRepository interface {
	PracticePrice(ctx context.Context, candidateID uuid.UUID, fallback int32) (int32, error)
}

// PracticePrice is what a practice session the Candidate starts now would be charged, the same amount Create
// debits. It reads nothing else and charges nothing.
func (s *Service) PracticePrice(ctx context.Context, candidateID uuid.UUID, role string) (domain.PracticePrice, error) {
	if role != candidateRole {
		return domain.PracticePrice{}, apperror.New(apperror.CodeForbidden, "only candidates have a practice price")
	}
	fallback := s.practicePrice(ctx)
	repository, ok := s.repository.(PracticePriceRepository)
	if !ok {
		return domain.PracticePrice{PracticeCoins: fallback}, nil
	}
	coins, err := repository.PracticePrice(ctx, candidateID, fallback)
	if err != nil {
		return domain.PracticePrice{}, err
	}
	return domain.PracticePrice{PracticeCoins: coins}, nil
}
