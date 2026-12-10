package service

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// staleDraftAge is how old an unconfirmed draft must be before the System Handler removes it. A live one is
// confirmed or dropped long before: the session is abandoned after minutes without a recording.
const staleDraftAge = 24 * time.Hour

// SaveDraft keeps one transcribed recording of the open question for the Candidate to review (KAN-389). It
// stores no answer: ConfirmDraft does. The text is cleaned like any answer, and no log carries it.
func (s *Service) SaveDraft(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, question domain.AskedQuestion, take domain.Take) (domain.AnswerDraft, error) {
	if role != candidateRole {
		return domain.AnswerDraft{}, apperror.New(apperror.CodeForbidden, "only candidates can answer interviews")
	}
	text, err := normalizeAnswer(take.Text)
	if err != nil {
		return domain.AnswerDraft{}, err
	}
	take.Text = text
	draft, err := s.repository.SaveDraft(ctx, candidateID, id, question, take, s.settings.RetakeLimit)
	if err != nil {
		return domain.AnswerDraft{}, err
	}
	draft.RetakesLeft = domain.RetakesLeft(draft.Take, s.settings.RetakeLimit)
	logger.FromContext(ctx).Info("interview answer draft saved",
		logger.Op("interview.draft"),
		logger.String("interview_id", id.String()),
		logger.String("user_id", candidateID.String()),
		logger.Int("question_index", int(draft.Position)),
		logger.Int("take", int(draft.Take)),
		logger.Int("bytes", len(draft.Transcript)),
	)
	return draft, nil
}

// ConfirmDraft stores the draft the Candidate reviewed (its position and take) as the answer. It follows the
// rules of any answer: a repeat changes nothing, and a session out of time ends after the answer is stored.
func (s *Service) ConfirmDraft(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, position, take int32) (domain.Session, error) {
	if role != candidateRole {
		return domain.Session{}, apperror.New(apperror.CodeForbidden, "only candidates can answer interviews")
	}
	session, err := s.repository.ConfirmDraft(ctx, candidateID, id, position, take)
	if err != nil {
		return domain.Session{}, err
	}
	logger.FromContext(ctx).Info("interview answer recorded",
		logger.Op("interview.answer"),
		logger.String("interview_id", id.String()),
		logger.String("user_id", candidateID.String()),
		logger.Int("question_index", int(position)),
		logger.Int("take", int(take)),
		logger.Int("answered_count", int(session.AnsweredCount)),
		logger.Int("question_count", int(session.QuestionCount)),
	)
	if session, err = s.endAfterAnswerIfTimeUp(ctx, candidateID, id, session); err != nil {
		return domain.Session{}, err
	}
	return presentSession(session), nil
}

// withRetakesLeft fills in what a delivered draft still allows.
func (s *Service) withRetakesLeft(delivery domain.Delivery, err error) (domain.Delivery, error) {
	if err != nil {
		return domain.Delivery{}, err
	}
	if delivery.Draft != nil {
		draft := *delivery.Draft
		draft.RetakesLeft = domain.RetakesLeft(draft.Take, s.settings.RetakeLimit)
		delivery.Draft = &draft
	}
	return delivery, nil
}
