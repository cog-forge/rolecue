package repository

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/domain"
	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository stores the AI hiring advice of Applications.
type Repository struct {
	queries *Queries
}

var _ service.Repository = (*Repository)(nil)

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{queries: New(pool)}
}

// Target finds the Application through a posting the Recruiter owns.
func (r *Repository) Target(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) (service.Target, error) {
	row, err := r.queries.GetAdviceTarget(ctx, GetAdviceTargetParams{
		ApplicationID: applicationID, JobPostingID: postingID, RecruiterID: recruiterID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return service.Target{}, domain.ErrApplicationNotFound
	}
	if err != nil {
		return service.Target{}, persistenceError(err)
	}
	target := service.Target{ApplicationStatus: row.Status, PostingTitle: row.Title}
	if row.InterviewID.Valid {
		id := uuid.UUID(row.InterviewID.Bytes)
		target.InterviewID = &id
	}
	return target, nil
}

// Get returns the stored advice, nil when the Recruiter has not asked yet.
func (r *Repository) Get(ctx context.Context, applicationID uuid.UUID) (*domain.Stored, error) {
	row, err := r.queries.GetApplicationAdvice(ctx, applicationID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, persistenceError(err)
	}
	return &domain.Stored{
		Advice: domain.Advice{
			ApplicationID: row.ApplicationID, Verdict: domain.Verdict(row.Verdict), Confidence: row.Confidence,
			Summary: row.Summary, Strengths: nonNil(row.Strengths), Concerns: nonNil(row.Concerns),
			ExplanationSource: domain.ExplanationSource(row.ExplanationSource), Source: domain.SourceAI,
			GeneratedAt: row.CreatedAt.Time,
		},
		Model: row.DecisionModel,
	}, nil
}

// RecordAccess writes the audit row of a Recruiter reading stored advice, which summarizes the interview.
func (r *Repository) RecordAccess(ctx context.Context, recruiterID, applicationID, interviewID uuid.UUID) error {
	if err := r.queries.InsertAdviceAccess(ctx, InsertAdviceAccessParams{
		RecruiterID: recruiterID, ApplicationID: applicationID, InterviewID: interviewID,
	}); err != nil {
		return persistenceError(err)
	}
	return nil
}

// Save keeps the advice unless one is stored already, and returns the stored one: of two requests that raced,
// both answer with the first.
func (r *Repository) Save(ctx context.Context, advice domain.Stored) (domain.Stored, error) {
	a := advice.Advice
	err := r.queries.InsertApplicationAdvice(ctx, InsertApplicationAdviceParams{
		ApplicationID: a.ApplicationID, Verdict: string(a.Verdict), Confidence: a.Confidence, Summary: a.Summary,
		Strengths: nonNil(a.Strengths), Concerns: nonNil(a.Concerns), ExplanationSource: string(a.ExplanationSource),
		DecisionModel: advice.Model, CreatedAt: pgtype.Timestamptz{Time: a.GeneratedAt, Valid: true},
	})
	if err != nil {
		return domain.Stored{}, persistenceError(err)
	}
	stored, err := r.Get(ctx, a.ApplicationID)
	if err != nil {
		return domain.Stored{}, err
	}
	if stored == nil {
		return domain.Stored{}, apperror.New(apperror.CodeInternal, "hiring advice was not stored")
	}
	return *stored, nil
}

// nonNil keeps an empty list as [] in JSON and in the array column, never null.
func nonNil(values []string) []string {
	if values == nil {
		return []string{}
	}
	return values
}

func persistenceError(err error) error {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return err
	}
	return apperror.Wrap(apperror.CodeInternal, "hiring advice persistence failed", err)
}
