package repository

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/dbnum"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// ListHistory returns one page of the Candidate's sessions, newest first, with the total of the filter.
// The page offset comes from the page and page size, which the service has already validated. Status is
// derived here from the stored completion and evaluation state.
func (r *Repository) ListHistory(ctx context.Context, candidateID uuid.UUID, filter domain.HistoryFilter) ([]domain.HistoryItem, int64, error) {
	var interviewType *string
	if filter.Type != "" {
		value := string(filter.Type)
		interviewType = &value
	}
	rows, err := r.queries.ListCandidateInterviews(ctx, ListCandidateInterviewsParams{
		CandidateID:   candidateID,
		InterviewType: interviewType,
		RoleProfileID: filter.RoleProfileID,
		StartedFrom:   timestamptz(filter.StartedFrom),
		StartedTo:     timestamptz(filter.StartedTo),
		PageOffset:    (filter.Page - 1) * filter.PageSize,
		PageLimit:     filter.PageSize,
	})
	if err != nil {
		return nil, 0, internal(err)
	}
	total, err := r.queries.CountCandidateInterviews(ctx, CountCandidateInterviewsParams{
		CandidateID:   candidateID,
		InterviewType: interviewType,
		RoleProfileID: filter.RoleProfileID,
		StartedFrom:   timestamptz(filter.StartedFrom),
		StartedTo:     timestamptz(filter.StartedTo),
	})
	if err != nil {
		return nil, 0, internal(err)
	}
	items := make([]domain.HistoryItem, 0, len(rows))
	for _, row := range rows {
		evaluation := domain.EvaluationStatus(row.EvaluationStatus).ForCandidate(domain.Type(row.Type))
		completedAt := timePtr(row.CompletedAt)
		// A Candidate never sees a recruitment score; practice scores stay visible.
		score, outcome := dbnum.Float(row.Score), row.ScoreOutcome
		if domain.Type(row.Type) == domain.TypeRecruitment {
			score, outcome = nil, nil
		}
		items = append(items, domain.HistoryItem{
			ID:               row.ID,
			Type:             domain.Type(row.Type),
			StartedAt:        row.StartedAt.Time,
			CompletedAt:      completedAt,
			EndReason:        (*domain.EndReason)(row.EndReason),
			EvaluationStatus: evaluation,
			Status:           domain.DeriveSessionStatus(completedAt, evaluation),
			Score:            score,
			ScoreOutcome:     outcome,
			RoleProfileTitle: row.RoleProfileTitle,
			JobPostingTitle:  row.JobPostingTitle,
			ApplicationID:    row.ApplicationID,
			FocusItemID:      row.FocusItemID,
		})
	}
	return items, total, nil
}

// ListPracticeRoles returns one page of the roles the Candidate practised, with the totals of the whole range.
func (r *Repository) ListPracticeRoles(ctx context.Context, candidateID uuid.UUID, filter domain.HistoryFilter) (domain.PracticeRolePage, error) {
	rows, err := r.queries.ListCandidatePracticeRoles(ctx, ListCandidatePracticeRolesParams{
		CandidateID: candidateID,
		StartedFrom: timestamptz(filter.StartedFrom),
		StartedTo:   timestamptz(filter.StartedTo),
		PageOffset:  (filter.Page - 1) * filter.PageSize,
		PageLimit:   filter.PageSize,
	})
	if err != nil {
		return domain.PracticeRolePage{}, internal(err)
	}
	totals, err := r.queries.CountCandidatePracticeRoles(ctx, CountCandidatePracticeRolesParams{
		CandidateID: candidateID,
		StartedFrom: timestamptz(filter.StartedFrom),
		StartedTo:   timestamptz(filter.StartedTo),
	})
	if err != nil {
		return domain.PracticeRolePage{}, internal(err)
	}
	items := make([]domain.PracticeRole, 0, len(rows))
	for _, row := range rows {
		items = append(items, domain.PracticeRole{
			RoleProfileID:  row.RoleProfileID,
			Title:          row.Title,
			SeniorityLevel: row.SeniorityLevel,
			SessionCount:   row.SessionCount,
			LastStartedAt:  row.LastStartedAt.Time,
			BestScore:      dbnum.Float(row.BestScore),
			LatestScore:    dbnum.Float(row.LatestScore),
		})
	}
	return domain.PracticeRolePage{Items: items, Total: totals.Roles, SessionTotal: totals.Sessions}, nil
}

// timestamptz turns an optional time into a query argument; nil becomes NULL.
func timestamptz(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *value, Valid: true}
}
