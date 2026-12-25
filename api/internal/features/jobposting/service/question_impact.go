package service

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"go.uber.org/zap"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// QuestionComparer is the AI that compares what a posting's questions were written from with an edit of it.
// language, "vi" or "en", is what its reasons are written in.
type QuestionComparer interface {
	CompareQuestions(ctx context.Context, before, after domain.QuestionInputs, questions []domain.PostingQuestion, language string) (domain.QuestionImpact, error)
}

// questionReader is an optional capability of the Repository.
type questionReader interface {
	Questions(ctx context.Context, recruiterID, id uuid.UUID) ([]domain.PostingQuestion, error)
}

// SetQuestionComparer turns on QuestionImpact. Without one, or with nil, it answers that the AI is not available.
func (s *Service) SetQuestionComparer(comparer QuestionComparer) { s.questions = comparer }

// QuestionImpact tells which changes of an unsaved edit matter for the posting's questions, and which questions
// no longer fit. It stores nothing. An edit that leaves the questions' inputs alone is answered without the AI.
func (s *Service) QuestionImpact(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, draft domain.Draft, language string) (domain.QuestionImpact, error) {
	none := domain.QuestionImpact{Changes: []domain.QuestionInputChange{}, OutdatedQuestionIDs: []uuid.UUID{}}
	if err := requireRecruiter(role); err != nil {
		return none, err
	}
	draft, err := validateDraft(draft)
	if err != nil {
		return none, err
	}
	posting, err := s.read(ctx, recruiterID, id)
	if err != nil {
		return none, err
	}
	reader, ok := s.repository.(questionReader)
	if !ok {
		return none, apperror.New(apperror.CodeDraftCheckUnavailable, "the AI check is not available")
	}
	questions, err := reader.Questions(ctx, recruiterID, id)
	if err != nil {
		return none, err
	}
	before := domain.QuestionInputs{
		Title: posting.Title, SeniorityLevel: posting.SeniorityLevel, Requirements: posting.Requirements,
		RefinementNote: posting.RefinementNote, RawText: posting.RawText,
	}
	after := domain.QuestionInputs{
		Title: draft.Title, SeniorityLevel: draft.SeniorityLevel, Requirements: draft.Requirements,
		RefinementNote: draft.RefinementNote, RawText: draft.RawText,
	}
	if len(questions) == 0 || sameQuestionInputs(before, after) {
		return none, nil
	}
	if s.questions == nil {
		return none, apperror.New(apperror.CodeDraftCheckUnavailable, "the AI check is not available")
	}
	ctx, cancel := context.WithTimeout(ctx, domain.DraftCheckTimeout)
	defer cancel()
	done := logger.Start(ctx, "jobposting.question_impact")
	impact, err := s.questions.CompareQuestions(ctx, before, after, questions, language)
	if err != nil {
		done(err)
		return none, apperror.Wrap(apperror.CodeDraftCheckUnavailable, "the AI check failed", err)
	}
	done(nil, zap.Int("changes", len(impact.Changes)), zap.Int("outdated", len(impact.OutdatedQuestionIDs)))
	impact.Changes = append(none.Changes, impact.Changes...)
	impact.OutdatedQuestionIDs = append(none.OutdatedQuestionIDs, impact.OutdatedQuestionIDs...)
	return impact, nil
}

// sameQuestionInputs ignores spacing: the text of a PDF that was exported again often differs only in that.
func sameQuestionInputs(a, b domain.QuestionInputs) bool {
	same := func(x, y string) bool {
		return strings.Join(strings.Fields(x), " ") == strings.Join(strings.Fields(y), " ")
	}
	return same(a.Title, b.Title) && a.SeniorityLevel == b.SeniorityLevel && same(a.RefinementNote, b.RefinementNote) &&
		same(a.RawText, b.RawText) && domain.SameRequirements(a.Requirements, b.Requirements)
}
