package service

import (
	"context"
	"fmt"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// GradeBandRepository stores each Recruiter's grade colours.
type GradeBandRepository interface {
	GradeBands(ctx context.Context, userID uuid.UUID) ([]domain.GradeBand, error)
	SaveGradeBands(ctx context.Context, userID uuid.UUID, bands []domain.GradeBand) error
}

// GradeBandList is what a Recruiter reads: the bands in force and whether they are the built-in ones.
type GradeBandList struct {
	Bands     []domain.GradeBand `json:"bands"`
	IsDefault bool               `json:"is_default"`
}

// GradeBands manages the colours a Recruiter gives to grade ranges.
type GradeBands struct{ repository GradeBandRepository }

// NewGradeBands builds the service.
func NewGradeBands(repository GradeBandRepository) (*GradeBands, error) {
	if repository == nil {
		return nil, fmt.Errorf("grade band repository is required")
	}
	return &GradeBands{repository: repository}, nil
}

func gradeBandRole(role string) error {
	if role != "recruiter" {
		return apperror.New(apperror.CodeForbidden, "recruiter access required")
	}
	return nil
}

// Get returns the Recruiter's bands, or the built-in ones when none are saved.
func (s *GradeBands) Get(ctx context.Context, userID uuid.UUID, role string) (GradeBandList, error) {
	if err := gradeBandRole(role); err != nil {
		return GradeBandList{}, err
	}
	bands, err := s.repository.GradeBands(ctx, userID)
	if err != nil {
		return GradeBandList{}, err
	}
	if len(bands) == 0 {
		return GradeBandList{Bands: domain.DefaultGradeBands(), IsDefault: true}, nil
	}
	return GradeBandList{Bands: bands}, nil
}

// Replace saves the Recruiter's whole list.
func (s *GradeBands) Replace(ctx context.Context, userID uuid.UUID, role string, bands []domain.GradeBand) (GradeBandList, error) {
	if err := gradeBandRole(role); err != nil {
		return GradeBandList{}, err
	}
	clean, err := domain.NormalizeGradeBands(bands)
	if err != nil {
		return GradeBandList{}, apperror.New(apperror.CodeValidation, err.Error())
	}
	if err := s.repository.SaveGradeBands(ctx, userID, clean); err != nil {
		return GradeBandList{}, err
	}
	return GradeBandList{Bands: clean}, nil
}

// Reset removes the saved list, so the built-in bands apply.
func (s *GradeBands) Reset(ctx context.Context, userID uuid.UUID, role string) (GradeBandList, error) {
	if err := gradeBandRole(role); err != nil {
		return GradeBandList{}, err
	}
	if err := s.repository.SaveGradeBands(ctx, userID, nil); err != nil {
		return GradeBandList{}, err
	}
	return GradeBandList{Bands: domain.DefaultGradeBands(), IsDefault: true}, nil
}
