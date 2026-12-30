package repository

import (
	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// recruiterInterview maps the interview columns of Application Detail. A nil id means the left join
// found no session, so the field is null.
func recruiterInterview(id *uuid.UUID, startedAt, completedAt pgtype.Timestamptz, evaluation *string, score *float64, outcome, record, endReason *string) *domain.InterviewSummary {
	if id == nil {
		return nil
	}
	completed := timePtr(completedAt)
	return &domain.InterviewSummary{
		ID: *id, StartedAt: startedAt.Time, CompletedAt: completed,
		Status: domain.InterviewStatus(completed, derefString(evaluation)), Score: score, ScoreOutcome: outcome,
		RecordStatus: derefString(record), EndReason: endReason,
	}
}

// candidateInterview maps the interview columns of the Candidate's own Application:
// the state only, never a score. A failed evaluation is not shown to them: the interview reads as completed.
func candidateInterview(id *uuid.UUID, completedAt pgtype.Timestamptz, evaluation, endReason *string) *domain.CandidateInterview {
	if id == nil {
		return nil
	}
	completed := timePtr(completedAt)
	status := domain.InterviewStatus(completed, derefString(evaluation))
	if status == "failed" {
		status = "completed"
	}
	return &domain.CandidateInterview{
		ID: *id, CompletedAt: completed,
		Status:    status,
		EndReason: endReason,
	}
}

func derefString(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
