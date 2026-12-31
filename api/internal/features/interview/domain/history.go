package domain

import (
	"time"

	"github.com/google/uuid"
)

// Page sizes for the Candidate's session history. The default is the common list default.
const (
	DefaultHistoryPageSize = 20
	MaxHistoryPageSize     = 100
)

// SessionStatus is the Candidate-facing state of a session. It stays in_progress until the session is
// completed; after that it is the evaluation state. The report uses the same derivation.
type SessionStatus string

const (
	StatusInProgress SessionStatus = "in_progress"
	StatusPending    SessionStatus = "pending"
	StatusCompleted  SessionStatus = "completed"
	StatusFailed     SessionStatus = "failed"
)

// DeriveSessionStatus maps a session's completion and evaluation state to the status the Candidate sees.
// An evaluation state is only meaningful once the session is completed.
func DeriveSessionStatus(completedAt *time.Time, evaluation EvaluationStatus) SessionStatus {
	if completedAt == nil {
		return StatusInProgress
	}
	return SessionStatus(evaluation)
}

// HistoryFilter selects a page of the Candidate's sessions. An empty Type matches every session type, and a nil
// RoleProfileID every role; a Role Profile of another Candidate matches nothing. StartedFrom
// (inclusive) and StartedTo (exclusive) bound the start time; nil leaves that side open.
type HistoryFilter struct {
	Type          Type
	RoleProfileID *uuid.UUID
	StartedFrom   *time.Time
	StartedTo     *time.Time
	Page          int32
	PageSize      int32
}

// HistoryItem is one row of the Candidate's session history. It is an allow-list: the questions, the
// turns, the feedback text, the recording path and any asset link are never part of it.
type HistoryItem struct {
	ID               uuid.UUID        `json:"id"`
	Type             Type             `json:"type" enums:"practice,recruitment"`
	StartedAt        time.Time        `json:"started_at"`
	CompletedAt      *time.Time       `json:"completed_at"`
	EndReason        *EndReason       `json:"end_reason" enums:"completed,left,abandoned,timed_out,stopped_early"`
	EvaluationStatus EvaluationStatus `json:"evaluation_status" enums:"pending,completed,failed"`
	Status           SessionStatus    `json:"status" enums:"in_progress,pending,completed,failed"`
	// Score is the weighted overall with two decimals; null for recruitment, until evaluated and when the
	// overall is withheld (ScoreOutcome withheld).
	Score *float64 `json:"score"`
	// ScoreOutcome is complete, partial or withheld for a rubric-graded practice session; null otherwise
	// (recruitment, not evaluated yet, or evaluated before rubric grading).
	ScoreOutcome     *string    `json:"score_outcome" enums:"complete,partial,withheld"`
	RoleProfileTitle *string    `json:"role_profile_title"`
	JobPostingTitle  *string    `json:"job_posting_title"`
	ApplicationID    *uuid.UUID `json:"application_id"`
	// FocusItemID is the Roadmap topic the practice was for, null for general practice and recruitment.
	FocusItemID *uuid.UUID `json:"focus_item_id"`
}

// HistoryPage is one page of the Candidate's session history, newest first.
type HistoryPage struct {
	Items    []HistoryItem `json:"items"`
	Total    int64         `json:"total"`
	Page     int32         `json:"page"`
	PageSize int32         `json:"page_size"`
}

// PracticeRole is the Candidate's practice of one Role Profile, summed up over its sessions in the filter.
type PracticeRole struct {
	RoleProfileID  uuid.UUID `json:"role_profile_id"`
	Title          string    `json:"title"`
	SeniorityLevel *string   `json:"seniority_level"`
	SessionCount   int64     `json:"session_count"`
	LastStartedAt  time.Time `json:"last_started_at"`
	// BestScore is the highest score of the sessions; null while none has one.
	BestScore *float64 `json:"best_score"`
	// LatestScore is the score of the newest session; null when that session has none.
	LatestScore *float64 `json:"latest_score"`
}

// PracticeRolePage is one page of practised roles, the most recently practised first. Total counts the roles and
// SessionTotal the practice sessions of all of them, not only of this page.
type PracticeRolePage struct {
	Items        []PracticeRole `json:"items"`
	Total        int64          `json:"total"`
	SessionTotal int64          `json:"session_total"`
	Page         int32          `json:"page"`
	PageSize     int32          `json:"page_size"`
}
