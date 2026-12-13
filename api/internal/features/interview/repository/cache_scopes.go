package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ApplicationPostingRecruiter resolves the posting and owning recruiter for an application,
// used to invalidate recruitment-scoped caches when a session starts.
func (r *Repository) ApplicationPostingRecruiter(ctx context.Context, applicationID uuid.UUID) (postingID, recruiterID uuid.UUID, err error) {
	if r.pool == nil || applicationID == uuid.Nil {
		return uuid.Nil, uuid.Nil, nil
	}
	err = r.pool.QueryRow(ctx, `
		SELECT a.job_posting_id, jp.recruiter_id
		FROM public.applications a
		JOIN public.job_postings jp ON jp.id = a.job_posting_id
		WHERE a.id = $1
	`, applicationID).Scan(&postingID, &recruiterID)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, uuid.Nil, nil
	}
	return postingID, recruiterID, err
}
