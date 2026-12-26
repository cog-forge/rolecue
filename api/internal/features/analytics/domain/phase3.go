package domain

import "github.com/google/uuid"

// FollowUpRecovery measures whether the Candidate recovers points when probed by AI follow-ups
// using interview_criterion_scores.evidence_turn_position joined to conversation_turns.kind = 'follow_up'.
type FollowUpRecovery struct {
	FollowUpQuestionCount int32   `json:"follow_up_question_count"`
	RecoveredCount        int32   `json:"recovered_count"`
	RecoveryRate          float64 `json:"recovery_rate"`
	Diagnosis             string  `json:"diagnosis"` // structuring_gap | depth_gap | balanced | insufficient_data
}

// ZeroPointTrap highlights a rubric criterion where the Candidate repeatedly scores 0 or very low (n >= 5).
type ZeroPointTrap struct {
	CriterionName string  `json:"criterion_name"`
	MetricName    string  `json:"metric_name"`
	Attempts      int32   `json:"attempts"`
	ZeroCount     int32   `json:"zero_count"`
	ZeroRate      float64 `json:"zero_rate"`
	AvgRatio      float64 `json:"avg_ratio"`
}

// PreFlightCheck is one deterministic readiness check before submitting a Job Posting for Admin review.
type PreFlightCheck struct {
	Code   string `json:"code"`
	Status string `json:"status"` // pass | warn | fail
	Title  string `json:"title"`
	Detail string `json:"detail"`
	// Params are the values inside Title, for a client that writes the check in its own language by Code.
	Params map[string]any `json:"params,omitempty"`
}

// PreFlightReadiness is returned by GET /job-postings/:id/preflight.
type PreFlightReadiness struct {
	JobPostingID           uuid.UUID        `json:"job_posting_id"`
	ReadinessScore         int32            `json:"readiness_score"`
	ReadyToSubmit          bool             `json:"ready_to_submit"`
	SubmissionCount        int32            `json:"submission_count"`
	LastRejectReason       *string          `json:"last_reject_reason,omitempty"`
	SeniorityLevel         string           `json:"seniority_level"`
	RequiredSkillCount     int32            `json:"required_skill_count"`
	RecommendedMaxRequired int32            `json:"recommended_max_required"`
	Checks                 []PreFlightCheck `json:"checks"`
}

// VideoTimelineEvent is one observation event from application_video_analyses (observations only, never a verdict).
// StartMs and EndMs are nil when the analyzer reported an observation without a video timestamp.
type VideoTimelineEvent struct {
	Type     string `json:"type"`
	StartMs  *int64 `json:"start_ms"`
	EndMs    *int64 `json:"end_ms"`
	Evidence string `json:"evidence"`
}

// VideoTimelineChapter maps one core interview question to its recording offset and overlapping video events.
type VideoTimelineChapter struct {
	QuestionNumber int32                `json:"question_number"`
	CoreQuestionID uuid.UUID            `json:"core_question_id"`
	QuestionText   string               `json:"question_text"`
	Difficulty     string               `json:"difficulty"`
	Score          *float64             `json:"score"`
	StartMs        int64                `json:"start_ms"`
	EndMs          *int64               `json:"end_ms,omitempty"`
	Events         []VideoTimelineEvent `json:"events"`
}

// VideoQuestionTimeline is returned by GET /job-postings/:id/applications/:applicationId/video-timeline.
type VideoQuestionTimeline struct {
	ApplicationID   uuid.UUID              `json:"application_id"`
	InterviewID     uuid.UUID              `json:"interview_id"`
	ClockExact      bool                   `json:"clock_exact"`
	AnalysisStatus  string                 `json:"analysis_status"`
	Summary         *string                `json:"summary,omitempty"`
	Chapters        []VideoTimelineChapter `json:"chapters"`
	UnalignedEvents []VideoTimelineEvent   `json:"unaligned_events"`
}
