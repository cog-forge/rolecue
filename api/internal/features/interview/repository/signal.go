package repository

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// SignalContext reads, under the session lock, what the signal model sees for the core question answered last
// (KAN-392). It is nil when no core question was answered yet, or when that question was skipped: a skip is
// weak without a model call and was stored with the skip.
func (r *Repository) SignalContext(ctx context.Context, candidateID, id uuid.UUID) (*domain.SignalContext, error) {
	var out *domain.SignalContext
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		header, err := lockSession(ctx, q, candidateID, id)
		if err != nil {
			return err
		}
		if header.CompletedAt.Valid {
			return domain.ErrInterviewCompleted
		}
		_, turns, err := readTurns(ctx, q, id)
		if err != nil {
			return err
		}
		number := domain.AnsweredCore(turns)
		if number == 0 {
			return nil
		}
		c := &domain.SignalContext{Type: domain.Type(header.Type), QuestionNumber: number, Exchanges: []domain.Exchange{}, Requirements: []domain.Requirement{}, Criteria: []string{}}
		for _, turn := range turns {
			if turn.QuestionNumber != number {
				continue
			}
			if turn.Kind == domain.TurnFollowUp {
				c.FollowUps++
			} else if turn.Skipped {
				return nil
			}
			c.Exchanges = append(c.Exchanges, domain.Exchange{Question: turn.Question, Answer: turn.Answer})
		}
		core, err := q.GetInterviewQuestion(ctx, GetInterviewQuestionParams{InterviewID: id, Position: number})
		if err != nil {
			return internal(err)
		}
		c.CoreQuestion = core.Content
		requirements, err := q.ListInterviewRequirements(ctx, id)
		if err != nil {
			return internal(err)
		}
		for _, row := range requirements {
			c.Requirements = append(c.Requirements, domain.Requirement{Name: row.Name, Target: row.Target, Type: row.Type})
		}
		names, err := q.ListQuestionCriterionNames(ctx, ListQuestionCriterionNamesParams{InterviewID: id, Position: number})
		if err != nil {
			return internal(err)
		}
		c.Criteria = append(c.Criteria, names...)
		out = c
		return nil
	})
	if err != nil {
		return nil, internal(err)
	}
	return out, nil
}

// SaveSignal stores the steering signal of core question questionNumber. SignalNone stores nothing.
func (r *Repository) SaveSignal(ctx context.Context, candidateID, id uuid.UUID, questionNumber int32, signal domain.Signal, source domain.SignalSource) error {
	if signal == domain.SignalNone {
		return nil
	}
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if _, err := lockSession(ctx, q, candidateID, id); err != nil {
			return err
		}
		return setSignal(ctx, q, id, questionNumber, signal, source)
	})
	if err != nil {
		return internal(err)
	}
	return nil
}

func setSignal(ctx context.Context, q *Queries, id uuid.UUID, questionNumber int32, signal domain.Signal, source domain.SignalSource) error {
	if err := q.SetQuestionSignal(ctx, SetQuestionSignalParams{
		InterviewID: id, Position: questionNumber, Signal: string(signal), SignalSource: string(source),
	}); err != nil {
		return internal(err)
	}
	return nil
}

// Signals returns the signal of every assigned core question in question order (SignalNone where there is
// none).
func (r *Repository) Signals(ctx context.Context, id uuid.UUID) ([]domain.Signal, error) {
	rows, err := r.queries.ListQuestionSignals(ctx, id)
	if err != nil {
		return nil, internal(err)
	}
	out := make([]domain.Signal, 0, len(rows))
	for _, row := range rows {
		signal := domain.SignalNone
		if row.Signal != nil {
			signal = domain.ParseSignal(*row.Signal)
		}
		out = append(out, signal)
	}
	return out, nil
}
