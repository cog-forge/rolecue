package repository

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// SaveDraft applies one transcribed recording to the draft of the open question (domain.NextDraft) under the
// session lock, with the same guards as an answer.
func (r *Repository) SaveDraft(ctx context.Context, candidateID, id uuid.UUID, question domain.AskedQuestion, take domain.Take) (domain.AnswerDraft, error) {
	var draft domain.AnswerDraft
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		header, err := lockSession(ctx, q, candidateID, id)
		if err != nil {
			return err
		}
		if header.CompletedAt.Valid {
			return domain.ErrInterviewCompleted
		}
		if err := requireOpenWindow(ctx, q, header.ApplicationID); err != nil {
			return err
		}
		_, turns, err := readTurns(ctx, q, id)
		if err != nil {
			return err
		}
		if question.Position != int32(len(turns))+1 {
			return domain.ErrTurnConflict
		}
		stored, err := openDraft(ctx, q, id, turns)
		if err != nil {
			return err
		}
		followUp, err := openFollowUp(ctx, q, id, turns)
		if err != nil {
			return err
		}
		if followUp != nil && (question.Kind != domain.TurnFollowUp || question.Text != followUp.Text) {
			return domain.ErrTurnConflict
		}
		if draft, err = domain.NextDraft(stored, question, take); err != nil {
			return err
		}
		return q.UpsertAnswerDraft(ctx, UpsertAnswerDraftParams{
			InterviewID: id, Position: draft.Position, Kind: string(draft.Kind), Question: draft.Question,
			AskedAt:    pgtype.Timestamptz{Time: draft.AskedAt, Valid: true},
			Transcript: draft.Transcript, Heard: draft.Heard, AudioMs: draft.Audio.Milliseconds(), Take: draft.Take,
			LowConfidence: draft.LowConfidence,
			ReplaceCount:  draft.ReplaceCount, AppendCount: draft.AppendCount,
			ClientThinkingMs: draft.ClientThinkingMs, WasHeld: draft.WasHeld,
		})
	})
	if err != nil {
		return domain.AnswerDraft{}, internal(err)
	}
	return draft, nil
}

// ConfirmDraft stores the reviewed draft as the answer at its position. A repeat of a stored position
// changes nothing; a stored draft that is not the one the Candidate reviewed is ErrDraftOutOfDate. The text
// they reviewed is stored, which differs from the draft when they edited it.
func (r *Repository) ConfirmDraft(ctx context.Context, candidateID, id uuid.UUID, reviewed domain.AnswerDraft) (domain.Session, error) {
	return r.appendAnswer(ctx, candidateID, id, func(q *Queries, turns []domain.Turn, _ int32) error {
		if reviewed.Position >= 1 && reviewed.Position <= int32(len(turns)) {
			return nil
		}
		draft, err := openDraft(ctx, q, id, turns)
		if err != nil {
			return err
		}
		if draft == nil || !draft.Reviewed(reviewed) {
			return domain.ErrDraftOutOfDate
		}
		if reviewed.Transcript != "" {
			edited := draft.Edit(reviewed.Transcript)
			draft = &edited
		}
		return commitDraft(ctx, q, id, *draft)
	})
}

// DeleteStaleDrafts removes drafts not recorded to since before.
func (r *Repository) DeleteStaleDrafts(ctx context.Context, before time.Time) (int64, error) {
	deleted, err := r.queries.DeleteStaleAnswerDrafts(ctx, pgtype.Timestamptz{Time: before, Valid: true})
	if err != nil {
		return 0, internal(err)
	}
	return deleted, nil
}

// openDraft is the session's draft for the question the next answer takes, nil without one.
func openDraft(ctx context.Context, q *Queries, id uuid.UUID, turns []domain.Turn) (*domain.AnswerDraft, error) {
	row, err := q.GetAnswerDraft(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, internal(err)
	}
	if row.Position != int32(len(turns))+1 {
		return nil, nil
	}
	return &domain.AnswerDraft{
		Position: row.Position, Kind: domain.TurnKind(row.Kind), Question: row.Question, AskedAt: row.AskedAt.Time,
		Transcript: row.Transcript, Heard: row.Heard, Audio: time.Duration(row.AudioMs) * time.Millisecond, Take: row.Take,
		LowConfidence: row.LowConfidence,
		ReplaceCount:  row.ReplaceCount, AppendCount: row.AppendCount,
		ClientThinkingMs: row.ClientThinkingMs, WasHeld: row.WasHeld,
	}, nil
}

// commitDraft stores a draft as the turn it was recorded for. The question and the time it was asked were
// taken from the delivered turn when the draft was saved.
func commitDraft(ctx context.Context, q *Queries, id uuid.UUID, draft domain.AnswerDraft) error {
	return insertTurnWithDraft(ctx, q, InsertInterviewTurnParams{
		InterviewID: id, Position: draft.Position, Kind: string(draft.Kind), Question: draft.Question, Answer: &draft.Transcript,
		Heard:   draft.Heard,
		AskedAt: pgtype.Timestamptz{Time: draft.AskedAt, Valid: !draft.AskedAt.IsZero()},
	}, &draft, true)
}
