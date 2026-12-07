package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/cog-forge/rolecue/api/internal/features/videoanalysis/domain"
	"github.com/cog-forge/rolecue/api/internal/features/videoanalysis/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository stores the AI video analyses of recruitment recordings.
type Repository struct {
	queries *Queries
}

var _ service.Repository = (*Repository)(nil)

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{queries: New(pool)}
}

// Target finds the Application through a posting the Recruiter owns.
func (r *Repository) Target(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) (service.Target, error) {
	row, err := r.queries.GetAnalysisTarget(ctx, GetAnalysisTargetParams{
		ApplicationID: applicationID, JobPostingID: postingID, RecruiterID: recruiterID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return service.Target{}, domain.ErrApplicationNotFound
	}
	if err != nil {
		return service.Target{}, persistenceError(err)
	}
	target := service.Target{RecordingReady: row.RecordStatus == "ready", Completed: row.Completed}
	if row.InterviewID.Valid {
		id := uuid.UUID(row.InterviewID.Bytes)
		target.InterviewID = &id
	}
	return target, nil
}

// Get returns the analysis of the Application, nil when none was asked for.
func (r *Repository) Get(ctx context.Context, applicationID uuid.UUID) (*domain.Stored, error) {
	row, err := r.queries.GetVideoAnalysis(ctx, applicationID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, persistenceError(err)
	}
	stored, err := toStored(row.ApplicationID, row.InterviewID, row.Status, row.RequestedBy, row.Attempts, row.OperationUrl,
		row.Summary, row.Events, row.Usage, row.FailureReason, row.RequestedAt, row.StartedAt, row.FinishedAt)
	if err != nil {
		return nil, err
	}
	return &stored, nil
}

// Queue starts an analysis, or starts it again after a failure while attempts remain. It changes nothing for
// a row that is queued, running, succeeded or out of attempts; the caller reads the row back.
func (r *Repository) Queue(ctx context.Context, applicationID, interviewID, requestedBy uuid.UUID) error {
	err := r.queries.QueueVideoAnalysis(ctx, QueueVideoAnalysisParams{
		ApplicationID: applicationID, InterviewID: interviewID, RequestedBy: requestedBy, MaxAttempts: domain.MaxAttempts,
	})
	if err != nil {
		return persistenceError(err)
	}
	return nil
}

// ListOpen returns up to limit analyses the System Handler still has work on, oldest first.
func (r *Repository) ListOpen(ctx context.Context, limit int32) ([]domain.Stored, error) {
	rows, err := r.queries.ListOpenVideoAnalyses(ctx, limit)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.Stored, 0, len(rows))
	for _, row := range rows {
		stored, err := toStored(row.ApplicationID, row.InterviewID, row.Status, row.RequestedBy, row.Attempts, row.OperationUrl,
			row.Summary, row.Events, row.Usage, row.FailureReason, row.RequestedAt, row.StartedAt, row.FinishedAt)
		if err != nil {
			return nil, err
		}
		out = append(out, stored)
	}
	return out, nil
}

func (r *Repository) MarkRunning(ctx context.Context, applicationID uuid.UUID, operationURL string) (bool, error) {
	n, err := r.queries.MarkVideoAnalysisRunning(ctx, MarkVideoAnalysisRunningParams{ApplicationID: applicationID, OperationUrl: &operationURL})
	if err != nil {
		return false, persistenceError(err)
	}
	return n > 0, nil
}

func (r *Repository) MarkSucceeded(ctx context.Context, applicationID uuid.UUID, summary string, events []domain.AnalysisEvent, usage domain.Usage) (bool, error) {
	if events == nil {
		events = []domain.AnalysisEvent{}
	}
	eventsJSON, err := json.Marshal(events)
	if err != nil {
		return false, persistenceError(err)
	}
	usageJSON, err := json.Marshal(usage)
	if err != nil {
		return false, persistenceError(err)
	}
	n, err := r.queries.MarkVideoAnalysisSucceeded(ctx, MarkVideoAnalysisSucceededParams{
		ApplicationID: applicationID, Summary: &summary, Events: eventsJSON, Usage: usageJSON,
	})
	if err != nil {
		return false, persistenceError(err)
	}
	return n > 0, nil
}

func (r *Repository) MarkFailed(ctx context.Context, applicationID uuid.UUID, reason domain.AnalysisFailureReason) (bool, error) {
	text := string(reason)
	n, err := r.queries.MarkVideoAnalysisFailed(ctx, MarkVideoAnalysisFailedParams{ApplicationID: applicationID, FailureReason: &text})
	if err != nil {
		return false, persistenceError(err)
	}
	return n > 0, nil
}

// RecordAccess writes the audit row of one Recruiter read of a finished analysis.
func (r *Repository) RecordAccess(ctx context.Context, recruiterID, applicationID, interviewID uuid.UUID) error {
	err := r.queries.InsertVideoAnalysisAccess(ctx, InsertVideoAnalysisAccessParams{
		RecruiterID: recruiterID, ApplicationID: applicationID, InterviewID: interviewID,
	})
	if err != nil {
		return persistenceError(err)
	}
	return nil
}

func toStored(applicationID, interviewID uuid.UUID, status string, requestedBy uuid.UUID, attempts int32, operationURL string,
	summary *string, events, usage []byte, failure *string, requestedAt, startedAt, finishedAt pgtype.Timestamptz) (domain.Stored, error) {
	stored := domain.Stored{
		ApplicationID: applicationID, InterviewID: interviewID, Status: domain.AnalysisStatus(status), RequestedBy: requestedBy,
		Attempts: int(attempts), OperationURL: operationURL, Summary: summary, RequestedAt: requestedAt.Time,
	}
	if len(events) > 0 {
		if err := json.Unmarshal(events, &stored.Events); err != nil {
			return domain.Stored{}, persistenceError(fmt.Errorf("decode stored events: %w", err))
		}
	}
	if len(usage) > 0 {
		var u domain.Usage
		if err := json.Unmarshal(usage, &u); err != nil {
			return domain.Stored{}, persistenceError(fmt.Errorf("decode stored usage: %w", err))
		}
		stored.Usage = &u
	}
	if failure != nil {
		reason := domain.AnalysisFailureReason(*failure)
		stored.FailureReason = &reason
	}
	if startedAt.Valid {
		t := startedAt.Time
		stored.StartedAt = &t
	}
	if finishedAt.Valid {
		t := finishedAt.Time
		stored.FinishedAt = &t
	}
	return stored, nil
}

func persistenceError(err error) error {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return err
	}
	return apperror.Wrap(apperror.CodeInternal, "video analysis persistence failed", err)
}
