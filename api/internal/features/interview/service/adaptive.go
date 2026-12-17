package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
)

// chooseNextQuestion decides which question fills the next core position, now that a core question ended
// (KAN-394, spec/SPEC-KAN-394-adaptive-questions.md). The repository decides under the session lock, once per
// position: a repeat, a retry or a reconnect finds the position decided and changes nothing, and it leaves a
// Recruitment session on its plan. It runs only when
// the Admin's adaptive_interview switch is on (the same switch as the early stop); off, the plan is asked as it
// was sampled. A failure never fails the interview: the position keeps its planned question, which is what an
// Admin who turned the feature off gets anyway.
func (s *Service) chooseNextQuestion(ctx context.Context, candidateID, id uuid.UUID) {
	if !s.earlyStopEnabled(ctx) {
		return
	}
	decided, err := s.repository.ChooseNext(ctx, candidateID, id)
	if err != nil {
		logger.FromContext(ctx).Warn("interview next question was not chosen", logger.Op("interview.adaptive"),
			logger.String("interview_id", id.String()), logger.Cause(err))
		return
	}
	if decided {
		logger.FromContext(ctx).Info("interview next question chosen", logger.Op("interview.adaptive"),
			logger.String("interview_id", id.String()))
	}
}
