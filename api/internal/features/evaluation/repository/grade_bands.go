package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// GradeBands reads the Recruiter's saved bands; nil means none were saved.
func (r *Repository) GradeBands(ctx context.Context, userID uuid.UUID) ([]domain.GradeBand, error) {
	raw, err := r.queries.GetGradeBands(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not read the grade colours", err)
	}
	var bands []domain.GradeBand
	if err := json.Unmarshal(raw, &bands); err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not read the grade colours", err)
	}
	return bands, nil
}

// SaveGradeBands stores the Recruiter's bands; nil removes them, so the built-in ones apply again.
func (r *Repository) SaveGradeBands(ctx context.Context, userID uuid.UUID, bands []domain.GradeBand) error {
	var err error
	if bands == nil {
		err = r.queries.DeleteGradeBands(ctx, userID)
	} else {
		var raw []byte
		if raw, err = json.Marshal(bands); err == nil {
			err = r.queries.UpsertGradeBands(ctx, UpsertGradeBandsParams{UserID: userID, Bands: raw})
		}
	}
	if err != nil {
		return apperror.Wrap(apperror.CodeInternal, "could not save the grade colours", err)
	}
	return nil
}
