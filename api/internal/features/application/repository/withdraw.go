package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
)

// WithdrawApplication takes the Candidate's own undecided Application out of the running. It takes the
// posting lock first, like every other change of an Application, and closes the posting when this was the
// last live one. It returns the posting and its Recruiter, whose cached lists changed.
func (r *Repository) WithdrawApplication(ctx context.Context, candidateID, applicationID uuid.UUID) (recruiterID, postingID uuid.UUID, err error) {
	err = pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		own, err := q.GetOwnApplicationPosting(ctx, GetOwnApplicationPostingParams{ID: applicationID, CandidateID: candidateID})
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrApplicationNotFound
		}
		if err != nil {
			return internal(err)
		}
		recruiterID, postingID = own.RecruiterID, own.JobPostingID
		postingStatus, err := q.LockPostingByID(ctx, postingID)
		if err != nil {
			return internal(err)
		}
		running, err := q.HasRunningInterview(ctx, &applicationID)
		if err != nil {
			return internal(err)
		}
		if running {
			return domain.ErrInterviewInProgress
		}
		written, err := q.SetApplicationWithdrawn(ctx, applicationID)
		if err != nil {
			return internal(err)
		}
		if written != 1 {
			return domain.ErrApplicationNotWithdrawable
		}
		_, err = evaluateTerminalClose(ctx, q, postingID, postingStatus)
		return err
	})
	if err != nil {
		return uuid.Nil, uuid.Nil, internal(err)
	}
	return recruiterID, postingID, nil
}
