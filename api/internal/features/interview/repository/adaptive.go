package repository

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ChooseNext decides, under the session lock, which question fills the position after the core question that
// just ended (KAN-394, spec/SPEC-KAN-394-adaptive-questions.md). The position is the number of core questions
// answered so far plus one. Nothing is decided, and false is returned, when the session has ended, when the
// next position is past the last one or is position 1, when it was already decided or delivered, or when its
// planned question is no longer in the bank. A decision is final: it rewrites core_question_id of the position
// once and stores the step and the reason, so a repeat, a retry or a late signal changes nothing.
func (r *Repository) ChooseNext(ctx context.Context, candidateID, id uuid.UUID) (bool, error) {
	decided := false
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		header, err := lockSession(ctx, q, candidateID, id)
		if err != nil {
			return err
		}
		// Practice only: the overall is a flat percentage with no difficulty calibration, so Recruitment asks the
		// plan as sampled to keep Candidates of one posting comparable.
		if header.CompletedAt.Valid || domain.Type(header.Type) != domain.TypePractice {
			return nil
		}
		_, turns, err := readTurns(ctx, q, id)
		if err != nil {
			return err
		}
		position := domain.AnsweredCore(turns) + 1
		state, err := q.ListChoiceState(ctx, id)
		if err != nil {
			return internal(err)
		}
		if position < 2 || int(position) > len(state) || state[position-1].Position != position {
			return nil
		}
		row := state[position-1]
		if row.ChoiceReason != nil || row.Asked {
			return nil
		}
		bankRows, err := q.ListVariantBank(ctx, id)
		if err != nil {
			return internal(err)
		}
		bank := make([]domain.VariantCandidate, 0, len(bankRows))
		var planned *domain.VariantCandidate
		for _, b := range bankRows {
			candidate := domain.VariantCandidate{
				ID: b.ID, Step: domain.ParseStep(b.Difficulty), MetricIDs: b.MetricIds, RoadmapItemID: b.RoadmapItemID,
			}
			bank = append(bank, candidate)
			if b.ID == row.PlannedCoreQuestionID {
				planned = &candidate
			}
		}
		if planned == nil {
			return nil
		}
		previous := state[position-2]
		current := domain.ParseStep(previous.AskedDifficulty)
		if previous.DifficultyStep != nil {
			current = domain.ParseStep(*previous.DifficultyStep)
		}
		excluded := make(map[uuid.UUID]bool, len(state))
		for _, other := range state {
			if other.Position != position {
				excluded[other.CoreQuestionID] = true
			}
		}
		in := domain.ChoiceInput{
			Planned: *planned, Current: current, Last: signalOf(previous.Signal),
			Excluded: excluded, Bank: bank,
			SameRoadmapItem: true,
			Seed:            domain.ChoiceSeed(id, position),
		}
		if position >= 3 {
			in.Previous = signalOf(state[position-3].Signal)
		}
		choice := domain.ChooseQuestion(in)
		changed, err := q.SetQuestionChoice(ctx, SetQuestionChoiceParams{
			InterviewID: id, Position: position, CoreQuestionID: choice.QuestionID,
			DifficultyStep: string(choice.Step), ChoiceReason: string(choice.Reason),
		})
		if err != nil {
			return internal(err)
		}
		decided = changed == 1
		return nil
	})
	if err != nil {
		return false, internal(err)
	}
	return decided, nil
}

func signalOf(stored *string) domain.Signal {
	if stored == nil {
		return domain.SignalNone
	}
	return domain.ParseSignal(*stored)
}
