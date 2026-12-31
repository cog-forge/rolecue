package repository

import (
	"context"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
)

// ResetFailedEvaluation reports whether a failed evaluation was put back in the queue.
func (r *Repository) ResetFailedEvaluation(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) (bool, error) {
	rows, err := r.queries.ResetFailedEvaluation(ctx, ResetFailedEvaluationParams{
		ApplicationID: applicationID, PostingID: postingID, RecruiterID: recruiterID,
	})
	if err != nil {
		return false, internal(err)
	}
	if rows > 0 {
		return true, nil
	}
	// Nothing was reset: a posting of someone else must look absent, not merely not retryable.
	owns, err := r.queries.RecruiterOwnsApplication(ctx, RecruiterOwnsApplicationParams{
		ApplicationID: applicationID, PostingID: postingID, RecruiterID: recruiterID,
	})
	if err != nil {
		return false, internal(err)
	}
	if !owns {
		return false, domain.ErrApplicationNotFound
	}
	return false, nil
}
