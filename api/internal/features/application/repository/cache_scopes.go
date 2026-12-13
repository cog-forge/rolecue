package repository

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// PostingRecruiterID resolves the owning recruiter of a posting for cache invalidation.
func (r *Repository) PostingRecruiterID(ctx context.Context, postingID uuid.UUID) (uuid.UUID, error) {
	if r.pool == nil {
		return uuid.Nil, nil
	}
	var recruiterID uuid.UUID
	err := r.pool.QueryRow(ctx, `SELECT recruiter_id FROM public.job_postings WHERE id = $1`, postingID).Scan(&recruiterID)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, nil
	}
	if err != nil {
		return uuid.Nil, err
	}
	return recruiterID, nil
}

// ApplicationScopes resolves (applicationID, postingID, recruiterID) for a batch of applications
// so background expiry and interview completion can invalidate recruiter- and posting-scoped caches.
func (r *Repository) ApplicationScopes(ctx context.Context, ids []uuid.UUID) ([]domain.ApplicationScope, error) {
	if r.pool == nil || len(ids) == 0 {
		return nil, nil
	}
	rows, err := r.pool.Query(ctx, `
		SELECT a.id, a.job_posting_id, jp.recruiter_id
		FROM public.applications a
		JOIN public.job_postings jp ON jp.id = a.job_posting_id
		WHERE a.id = ANY($1)
	`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.ApplicationScope, 0, len(ids))
	for rows.Next() {
		var s domain.ApplicationScope
		if err := rows.Scan(&s.ApplicationID, &s.PostingID, &s.RecruiterID); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}
