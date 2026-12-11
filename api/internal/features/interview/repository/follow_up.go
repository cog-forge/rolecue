package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// SaveFollowUp freezes the proposed question if its slot is still open. A reconnect on another API
// instance can deliver the next core question while the LLM is deciding. Whichever write wins the
// session lock owns the position. A second proposal cannot replace a question already delivered.
func (r *Repository) SaveFollowUp(ctx context.Context, candidateID, id uuid.UUID, voice string, question domain.AskedQuestion) (domain.Delivery, error) {
	var delivery domain.Delivery
	err := r.atTurnBoundary(ctx, candidateID, id, voice, func(q *Queries, turns []domain.Turn, count int32, d *domain.Delivery) error {
		delivery = *d
		if question.Position != int32(len(turns))+1 || question.QuestionNumber != domain.AnsweredCore(turns) {
			return nil
		}
		open, err := openFollowUp(ctx, q, id, turns)
		if err != nil {
			return err
		}
		if open != nil {
			delivery.Question, delivery.RestoredQuestion = open, true
			draft, err := openDraft(ctx, q, id, turns)
			if draft != nil && draft.For(*open) {
				delivery.Draft = draft
			}
			return err
		}
		draft, err := openDraft(ctx, q, id, turns)
		if err != nil || draft != nil {
			// Deliver restores the already open question, including pre-KAN-409 drafts.
			return err
		}
		if next, ok := domain.NextCore(turns, count); ok {
			core, err := q.GetInterviewQuestion(ctx, GetInterviewQuestionParams{InterviewID: id, Position: next.QuestionNumber})
			if err != nil {
				return internal(err)
			}
			if core.AskedAt.Valid {
				return nil
			}
		}
		cues, err := json.Marshal(question.Cues)
		if err != nil {
			return internal(err)
		}
		askedAt, err := q.SetOpenFollowUp(ctx, SetOpenFollowUpParams{
			InterviewID: id, Position: question.QuestionNumber, FollowUpText: &question.Text, FollowUpCues: cues,
		})
		if err != nil {
			return internal(err)
		}
		question.AskedAt = askedAt.Time
		delivery.Question = &question
		return nil
	})
	return delivery, err
}

// openFollowUp reads the follow-up kept on the last answered core question, if any. Answers and
// completion clear it under the same session lock.
func openFollowUp(ctx context.Context, q *Queries, id uuid.UUID, turns []domain.Turn) (*domain.AskedQuestion, error) {
	number := domain.AnsweredCore(turns)
	if number == 0 {
		return nil, nil
	}
	row, err := q.GetOpenFollowUp(ctx, GetOpenFollowUpParams{InterviewID: id, Position: number})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, internal(err)
	}
	question := &domain.AskedQuestion{
		Position: int32(len(turns)) + 1, QuestionNumber: number, Kind: domain.TurnFollowUp,
		Text: *row.FollowUpText, AskedAt: row.FollowUpAskedAt.Time,
	}
	if len(row.FollowUpCues) != 0 {
		if err := json.Unmarshal(row.FollowUpCues, &question.Cues); err != nil {
			return nil, internal(err)
		}
	}
	return question, nil
}
