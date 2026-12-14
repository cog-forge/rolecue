package repository

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ClarifyContext reads what the open question needs to be clarified (KAN-414): the session type, the role
// title, the approved explanation snapshot of its core question, the material the leak guard compares a
// rephrasing with, and the rephrasings already stored for the position and for the whole session. It does not
// lock the session: a clarification changes nothing a concurrent answer reads.
func (r *Repository) ClarifyContext(ctx context.Context, candidateID, id uuid.UUID, question domain.AskedQuestion) (domain.ClarifyContext, error) {
	base, err := r.queries.GetClarifyBase(ctx, GetClarifyBaseParams{ID: id, CandidateID: candidateID, QuestionNumber: question.QuestionNumber})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ClarifyContext{}, domain.ErrInterviewNotFound
	}
	if err != nil {
		return domain.ClarifyContext{}, internal(err)
	}
	stored, err := r.queries.ListInterviewClarifications(ctx, id)
	if err != nil {
		return domain.ClarifyContext{}, internal(err)
	}
	out := domain.ClarifyContext{Type: domain.Type(base.Type), RoleTitle: base.RoleTitle, Approved: base.Approved}
	out.Guard = append(out.Guard, base.ExpectedAnswer)
	out.Guard = append(out.Guard, base.Probes...)
	out.Guard = append(out.Guard, base.RedFlags...)
	for _, row := range stored {
		out.InSession += len(row.Texts)
		if row.Position == question.Position {
			out.Earlier = append([]string(nil), row.Texts...)
		}
	}
	return out, nil
}

// AppendRephrase stores a model rephrasing of the position under the session lock, when both caps still allow
// it. The caps were checked before the model call, so this check only matters when two requests of one session
// raced; it then reports false with the texts that won.
func (r *Repository) AppendRephrase(ctx context.Context, candidateID, id uuid.UUID, position int32, text string, perQuestion, perSession int32) ([]string, bool, error) {
	var texts []string
	stored := false
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if _, err := lockSession(ctx, q, candidateID, id); err != nil {
			return err
		}
		rows, err := q.ListInterviewClarifications(ctx, id)
		if err != nil {
			return internal(err)
		}
		onQuestion, inSession := 0, 0
		for _, row := range rows {
			inSession += len(row.Texts)
			if row.Position == position {
				onQuestion = len(row.Texts)
				texts = row.Texts
			}
		}
		if !domain.ClarifyRephraseAllowed(onQuestion, inSession, perQuestion, perSession) {
			return nil
		}
		texts, err = q.AppendInterviewClarification(ctx, AppendInterviewClarificationParams{InterviewID: id, Position: position, Text: text})
		if err != nil {
			return internal(err)
		}
		stored = true
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	return texts, stored, nil
}
