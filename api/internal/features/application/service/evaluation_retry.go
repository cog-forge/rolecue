package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// EvaluationRetrier is the persistence behind RetryEvaluation.
type EvaluationRetrier interface {
	ResetFailedEvaluation(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) (bool, error)
}

// RetryEvaluation queues a failed interview evaluation again (N-6): the automatic attempts may be used up
// while the Recruiter still has no score to decide on.
func (s *Service) RetryEvaluation(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) error {
	if role != recruiterRole {
		return apperror.New(apperror.CodeForbidden, "only recruiters can retry an evaluation")
	}
	repository, ok := s.repository.(EvaluationRetrier)
	if !ok {
		return apperror.New(apperror.CodeInternal, "evaluation retry is not configured")
	}
	queued, err := repository.ResetFailedEvaluation(ctx, recruiterID, postingID, applicationID)
	if err != nil {
		return err
	}
	if !queued {
		return apperror.New(apperror.CodeEvaluationNotRetryable, "There is no failed evaluation to retry.")
	}
	return nil
}
