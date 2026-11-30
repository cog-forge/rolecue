package repository

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/voice/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type Repository struct{ queries *Queries }

func NewRepository(db DBTX) *Repository {
	return &Repository{queries: New(db)}
}

func (r *Repository) ListActive(ctx context.Context, filter domain.ListFilter) ([]domain.Voice, int64, error) {
	rows, err := r.queries.ListActiveVoices(ctx, ListActiveVoicesParams{PageLimit: filter.Limit, PageOffset: filter.Offset})
	if err != nil {
		return nil, 0, apperror.Wrap(apperror.CodeInternal, "voice persistence failed", err)
	}
	total, err := r.queries.CountActiveVoices(ctx)
	if err != nil {
		return nil, 0, apperror.Wrap(apperror.CodeInternal, "voice persistence failed", err)
	}
	out := make([]domain.Voice, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.Voice{ID: row.ID, Name: row.Name, Locale: row.Locale, Gender: row.Gender})
	}
	return out, total, nil
}

// PreviewTarget reads the provider voice behind an active voice. A voice that is missing, inactive or
// never synced from a provider has nothing to speak with, and reads as not found.
func (r *Repository) PreviewTarget(ctx context.Context, id uuid.UUID) (domain.PreviewTarget, error) {
	row, err := r.queries.GetActiveVoiceForPreview(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.PreviewTarget{}, apperror.Wrap(apperror.CodeVoiceNotFound, "voice not found", err)
	}
	if err != nil {
		return domain.PreviewTarget{}, apperror.Wrap(apperror.CodeInternal, "voice persistence failed", err)
	}
	target := domain.PreviewTarget{}
	if row.ProviderVoiceID != nil {
		target.ProviderVoiceID = *row.ProviderVoiceID
	}
	if row.Locale != nil {
		target.Locale = *row.Locale
	}
	return target, nil
}
