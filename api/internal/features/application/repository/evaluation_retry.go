package repository

import (
	"context"

	"github.com/google/uuid"
)

// ResetFailedEvaluation reports whether a failed evaluation was put back in the queue.
func (r *Repository) ResetFailedEvaluation(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) (bool, error) {
	rows, err := r.queries.ResetFailedEvaluation(ctx, ResetFailedEvaluationParams{
		ApplicationID: applicationID, PostingID: postingID, RecruiterID: recruiterID,
	})
	if err != nil {
		return false, internal(err)
	}
	return rows > 0, nil
}
