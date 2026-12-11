package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Skip stores that the Candidate passed the open question on purpose (KAN-410). It is the Candidate's action,
// so like a typed answer it is accepted when the time limit has just passed, and the session then ends.
func (s *Service) Skip(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, question domain.AskedQuestion) (domain.Session, error) {
	if role != candidateRole {
		return domain.Session{}, apperror.New(apperror.CodeForbidden, "only candidates can answer interviews")
	}
	session, err := s.repository.SkipTurn(ctx, candidateID, id, question, s.configuredFollowUpLimit(ctx))
	if err != nil {
		return domain.Session{}, err
	}
	logger.FromContext(ctx).Info("interview question skipped",
		logger.Op("interview.skip"),
		logger.String("interview_id", id.String()),
		logger.String("user_id", candidateID.String()),
		logger.Int("question_index", int(question.Position)),
		logger.Int("answered_count", int(session.AnsweredCount)),
		logger.Int("question_count", int(session.QuestionCount)),
	)
	session, err = s.endAfterAnswerIfTimeUp(ctx, candidateID, id, session)
	if err != nil {
		return domain.Session{}, err
	}
	return presentSession(session), nil
}

// MarkSTTFailed records that a recording of core question questionNumber could not be turned into text.
func (s *Service) MarkSTTFailed(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, questionNumber int32) error {
	if role != candidateRole {
		return apperror.New(apperror.CodeForbidden, "only candidates can answer interviews")
	}
	return s.repository.MarkSTTFailed(ctx, candidateID, id, questionNumber)
}
