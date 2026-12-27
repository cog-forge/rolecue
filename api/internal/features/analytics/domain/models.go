// Package domain defines the data-utilization contracts: Candidate practice goals & personal improvement
// insights, Recruiter hiring goals & funnel intelligence, and per-account usage reporting.
package domain

import (
	"time"

	"github.com/google/uuid"
)

// Cold-start thresholds and statistical guardrails.
const (
	CandidateTier2MinSessions   = 3
	CandidateTier2MinVoiceTurns = 15
	RecruiterMinSampleSize      = 5
	RecruiterPacingMinDays      = 3
	ThinkingTimeCapMs           = 60000
	DefaultCandidateTargetScore = 80.0
	DefaultRecruiterMinScore    = 75.0
	MaxPriorityRoadmapItems     = 3
)

// CandidateGoal is a Candidate's practice goal attached 1-to-1 to a Role Profile.
type CandidateGoal struct {
	RoleProfileID        uuid.UUID   `json:"role_profile_id"`
	WeeklySessionsTarget int32       `json:"weekly_sessions_target"`
	TargetScore          float64     `json:"target_score"`
	TargetDate           *string     `json:"target_date,omitempty"`
	PriorityItemIDs      []uuid.UUID `json:"priority_item_ids"`
	CreatedAt            time.Time   `json:"created_at"`
	UpdatedAt            time.Time   `json:"updated_at"`
}

// UpsertCandidateGoalInput is the request payload for PUT /role-profiles/:id/goal.
type UpsertCandidateGoalInput struct {
	WeeklySessionsTarget int32       `json:"weekly_sessions_target"`
	TargetScore          float64     `json:"target_score"`
	TargetDate           *string     `json:"target_date"`
	PriorityItemIDs      []uuid.UUID `json:"priority_item_ids"`
}

// DifficultyStat summarizes practice performance on one question difficulty step.
type DifficultyStat struct {
	Difficulty    string   `json:"difficulty"`
	QuestionCount int32    `json:"question_count"`
	AvgScore      *float64 `json:"avg_score"`
	SkipRate      float64  `json:"skip_rate"`
}

// QuestionTypeStat summarizes practice performance by rubric question type.
type QuestionTypeStat struct {
	QuestionType  string   `json:"question_type"`
	QuestionCount int32    `json:"question_count"`
	AvgScore      *float64 `json:"avg_score"`
	SkipRate      float64  `json:"skip_rate"`
}

// MetricTrendPoint is one practice session's average score on one evaluation metric.
type MetricTrendPoint struct {
	InterviewID uuid.UUID `json:"interview_id"`
	CompletedAt time.Time `json:"completed_at"`
	MetricID    uuid.UUID `json:"metric_id"`
	MetricName  string    `json:"metric_name"`
	Score       float64   `json:"score"`
}

// RoadmapTopicGap represents one Roadmap topic and its current practice status.
type RoadmapTopicGap struct {
	ItemID        uuid.UUID `json:"item_id"`
	Title         string    `json:"title"`
	Priority      bool      `json:"priority"`
	Status        string    `json:"status"`
	AvgScore      *float64  `json:"avg_score"`
	QuestionCount int32     `json:"question_count"`
}

// ReflexSummary holds Tier 2 per-question behavioral telemetry (Candidate practice only).
type ReflexSummary struct {
	VoiceTurnCount       int32   `json:"voice_turn_count"`
	MedianThinkingMs     *int32  `json:"median_thinking_ms"`
	MedianSpeakingMs     *int32  `json:"median_speaking_ms"`
	AvgRetakeCount       float64 `json:"avg_retake_count"`
	TotalNudges          int32   `json:"total_nudges"`
	TotalRepeats         int32   `json:"total_repeats"`
	LowConfidenceRate    float64 `json:"low_confidence_rate"`
	StoppedEarlySessions int32   `json:"stopped_early_sessions"`
	WeakSignalQuestions  int32   `json:"weak_signal_questions"`
	OffFocusQuestions    int32   `json:"off_focus_questions"`
}

// GoalPacing reports progress toward a Candidate's goal.
type GoalPacing struct {
	Status           string   `json:"status"` // on_track | at_risk | behind | achieved | no_goal
	SessionsThisWeek int32    `json:"sessions_this_week"`
	WeeklyTarget     int32    `json:"weekly_target"`
	AchievedTopics   int32    `json:"achieved_topics"`
	TotalTopics      int32    `json:"total_topics"`
	LatestAvgScore   *float64 `json:"latest_avg_score"`
	TargetScore      float64  `json:"target_score"`
	DaysRemaining    *int32   `json:"days_remaining,omitempty"`
	ReadinessPercent int32    `json:"readiness_percent"`
}

// TurnScatterPoint pairs one practice core question's score with its thinking time for the
// Score vs Thinking Time 4-quadrant scatter chart (Tier 2).
type TurnScatterPoint struct {
	Difficulty       string  `json:"difficulty"`
	QuestionType     string  `json:"question_type"`
	Score            float64 `json:"score"`
	ClientThinkingMs int32   `json:"client_thinking_ms"`
}

// CandidateRecommendation is an actionable, deterministic coaching suggestion.
type CandidateRecommendation struct {
	Code        string         `json:"code"`
	Severity    string         `json:"severity"` // info | warning | action
	Title       string         `json:"title"`
	Detail      string         `json:"detail"`
	Params      map[string]any `json:"params,omitempty"`
	ActionType  string         `json:"action_type"` // start_practice | focus_topic | review_strategy | set_goal
	FocusItemID *uuid.UUID     `json:"focus_item_id,omitempty"`
}

// CandidateRoleInsights is returned by GET /role-profiles/:id/insights.
type CandidateRoleInsights struct {
	RoleProfileID       uuid.UUID                 `json:"role_profile_id"`
	RoleProfileTitle    string                    `json:"role_profile_title"`
	Tier                int                       `json:"tier"` // 0 (diagnostic), 1 (session), 2 (full trend + reflex)
	CompletedSessions   int32                     `json:"completed_sessions"`
	VoiceTurnCount      int32                     `json:"voice_turn_count"`
	Goal                *CandidateGoal            `json:"goal"`
	Pacing              GoalPacing                `json:"pacing"`
	TopicGaps           []RoadmapTopicGap         `json:"topic_gaps"`
	DifficultyBreakdown []DifficultyStat          `json:"difficulty_breakdown"`
	QuestionTypes       []QuestionTypeStat        `json:"question_types"`
	MetricTrend         []MetricTrendPoint        `json:"metric_trend"`
	TurnScatter         []TurnScatterPoint        `json:"turn_scatter"`
	Reflex              *ReflexSummary            `json:"reflex,omitempty"`
	FollowUpRecovery    *FollowUpRecovery         `json:"follow_up_recovery,omitempty"`
	ZeroPointTraps      []ZeroPointTrap           `json:"zero_point_traps"`
	Recommendations     []CandidateRecommendation `json:"recommendations"`
}

// MetricDelta compares one evaluation metric in the just-completed session against the prior baseline.
type MetricDelta struct {
	MetricName    string   `json:"metric_name"`
	CurrentScore  float64  `json:"current_score"`
	BaselineScore *float64 `json:"baseline_score"`
	Delta         *float64 `json:"delta"`
}

// InterviewDelta is returned by GET /interviews/:id/delta for a completed practice interview.
type InterviewDelta struct {
	InterviewID          uuid.UUID     `json:"interview_id"`
	RoleProfileID        uuid.UUID     `json:"role_profile_id"`
	BaselineSessionCount int32         `json:"baseline_session_count"`
	CurrentScore         *float64      `json:"current_score"`
	BaselineAvgScore     *float64      `json:"baseline_avg_score"`
	ScoreDelta           *float64      `json:"score_delta"`
	CurrentThinkingMs    *int32        `json:"current_thinking_ms"`
	BaselineThinkingMs   *int32        `json:"baseline_thinking_ms"`
	ThinkingDeltaMs      *int32        `json:"thinking_delta_ms"`
	CurrentAvgRetakes    float64       `json:"current_avg_retakes"`
	BaselineAvgRetakes   *float64      `json:"baseline_avg_retakes"`
	SessionsThisWeek     int32         `json:"sessions_this_week"`
	WeeklyTarget         *int32        `json:"weekly_target,omitempty"`
	MetricDeltas         []MetricDelta `json:"metric_deltas"`
}

// CandidateOverviewProfile is a compact per-profile summary for Candidate Dashboard.
type CandidateOverviewProfile struct {
	RoleProfileID     uuid.UUID                `json:"role_profile_id"`
	Title             string                   `json:"title"`
	Tier              int                      `json:"tier"`
	CompletedSessions int32                    `json:"completed_sessions"`
	Goal              *CandidateGoal           `json:"goal"`
	Pacing            GoalPacing               `json:"pacing"`
	TopRecommendation *CandidateRecommendation `json:"top_recommendation,omitempty"`
}

// CandidateOverviewInsights is returned by GET /candidate/overview/insights.
type CandidateOverviewInsights struct {
	Profiles []CandidateOverviewProfile `json:"profiles"`
}

// RecruiterGoal is a Recruiter's hiring goal attached 1-to-1 to a Job Posting.
type RecruiterGoal struct {
	JobPostingID          uuid.UUID `json:"job_posting_id"`
	TargetHires           int32     `json:"target_hires"`
	TargetDeadline        string    `json:"target_deadline"`
	MinScoreThreshold     float64   `json:"min_score_threshold"`
	TargetApplications    *int32    `json:"target_applications,omitempty"`
	TargetInterviewed     *int32    `json:"target_interviewed,omitempty"`
	TargetQualified       *int32    `json:"target_qualified,omitempty"`
	EffectiveApplications int32     `json:"effective_applications"`
	EffectiveInterviewed  int32     `json:"effective_interviewed"`
	EffectiveQualified    int32     `json:"effective_qualified"`
	CreatedAt             time.Time `json:"created_at"`
	UpdatedAt             time.Time `json:"updated_at"`
}

// UpsertRecruiterGoalInput is the request payload for PUT /job-postings/:id/goal.
type UpsertRecruiterGoalInput struct {
	TargetHires        int32   `json:"target_hires"`
	TargetDeadline     string  `json:"target_deadline"`
	MinScoreThreshold  float64 `json:"min_score_threshold"`
	TargetApplications *int32  `json:"target_applications"`
	TargetInterviewed  *int32  `json:"target_interviewed"`
	TargetQualified    *int32  `json:"target_qualified"`
}

// FunnelCounts holds the 5-stage recruitment funnel for one Job Posting.
type FunnelCounts struct {
	Applied           int32    `json:"applied"`
	CVApproved        int32    `json:"cv_approved"`
	Interviewed       int32    `json:"interviewed"` // completed + erased_interviews
	InProgressCount   int32    `json:"in_progress_count"`
	ErasedInterviews  int32    `json:"erased_interviews"`
	Qualified         int32    `json:"qualified"`
	Hired             int32    `json:"hired"`
	PendingCVOver48h  int32    `json:"pending_cv_over_48h"`
	TimedOutCount     int32    `json:"timed_out_count"`
	StoppedEarlyCount int32    `json:"stopped_early_count"`
	CompletedCount    int32    `json:"completed_count"`
	AvgScore          *float64 `json:"avg_score"`
	CVPassRate        float64  `json:"cv_pass_rate"`
	QualificationRate float64  `json:"qualification_rate"`
}

// RecruiterPacing reports progress toward a Job Posting's hiring goal.
type RecruiterPacing struct {
	Status           string `json:"status"` // on_track | at_risk | behind | achieved | too_early | no_goal
	DaysOpen         int32  `json:"days_open"`
	DaysRemaining    *int32 `json:"days_remaining,omitempty"`
	HiresProgressPct int32  `json:"hires_progress_pct"`
	TimeElapsedPct   int32  `json:"time_elapsed_pct"`
}

// SlotForecast estimates whether current interview_slot capacity is enough to reach target_qualified.
type SlotForecast struct {
	SlotsPurchased        bool    `json:"slots_purchased"`
	TotalSlots            int32   `json:"total_slots"`
	ConsumedSlots         int32   `json:"consumed_slots"`
	RemainingSlots        int32   `json:"remaining_slots"`
	EstimatedSlotsNeeded  int32   `json:"estimated_slots_needed"`
	ShortfallSlots        int32   `json:"shortfall_slots"`
	UsedQualificationRate float64 `json:"used_qualification_rate"`
	UsingDefaultRate      bool    `json:"using_default_rate"`
}

// AnonymizedQuestionHealth summarizes question difficulty & friction across a Job Posting (Fairness Boundary:
// strictly anonymized at the posting/question level, never per candidate, only populated when sample_count >= 5).
type AnonymizedQuestionHealth struct {
	CoreQuestionID uuid.UUID `json:"core_question_id"`
	Content        string    `json:"content"`
	Difficulty     string    `json:"difficulty"`
	SampleCount    int32     `json:"sample_count"`
	AvgScore       *float64  `json:"avg_score"`
	SkipRate       float64   `json:"skip_rate"`
	AvgRepeats     float64   `json:"avg_repeats"`
}

// RecruiterSuggestion is a data-backed action recommendation for a Job Posting.
type RecruiterSuggestion struct {
	Code       string         `json:"code"`
	Severity   string         `json:"severity"` // info | warning | critical
	Title      string         `json:"title"`
	Detail     string         `json:"detail"`
	Params     map[string]any `json:"params,omitempty"`
	ActionType string         `json:"action_type"` // review_cvs | adjust_duration | review_question_bank | fund_slots | review_qualified | improve_jd | set_goal
}

// JobPostingIntelligence is returned by GET /job-postings/:id/intelligence.
type JobPostingIntelligence struct {
	JobPostingID      uuid.UUID                  `json:"job_posting_id"`
	Title             string                     `json:"title"`
	Status            string                     `json:"status"`
	Goal              *RecruiterGoal             `json:"goal"`
	Funnel            FunnelCounts               `json:"funnel"`
	Pacing            RecruiterPacing            `json:"pacing"`
	SlotForecast      SlotForecast               `json:"slot_forecast"`
	ScoreDistribution []float64                  `json:"score_distribution"`
	QuestionHealth    []AnonymizedQuestionHealth `json:"question_health"`
	Suggestions       []RecruiterSuggestion      `json:"suggestions"`
}

// QuotaItem represents one rate/resource quota bar for an account.
type QuotaItem struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Used  int64  `json:"used"`
	Limit int64  `json:"limit"`
}

// CandidateUsage holds self-service usage statistics for a Candidate (no internal provider USD cost).
type CandidateUsage struct {
	PracticeSessionsTotal     int64 `json:"practice_sessions_total"`
	PracticeSessionsCompleted int64 `json:"practice_sessions_completed"`
	QuestionsAnswered         int64 `json:"questions_answered"`
	TotalSpeakingMs           int64 `json:"total_speaking_ms"`
	ActiveDaysInWindow        int64 `json:"active_days_in_window"`
	CoinsSpentInWindow        int64 `json:"coins_spent_in_window"`
	RoleProfilesCount         int64 `json:"role_profiles_count"`
	ApplicationsCount         int64 `json:"applications_count"`
}

// RecruiterUsage holds self-service usage statistics for a Recruiter (no internal provider USD cost).
type RecruiterUsage struct {
	ActivePostingsCount      int64    `json:"active_postings_count"`
	TotalPostingsCount       int64    `json:"total_postings_count"`
	ReusableQuestionsCount   int64    `json:"reusable_questions_count"`
	ApplicationsInWindow     int64    `json:"applications_in_window"`
	InterviewsConsumedWindow int64    `json:"interviews_consumed_in_window"`
	QualifiedInWindow        int64    `json:"qualified_in_window"`
	CoinsSpentInWindow       int64    `json:"coins_spent_in_window"`
	CoinsPerQualified        *float64 `json:"coins_per_qualified"`
}

// UsageWindow is the period of the usage figures: From inclusive, To exclusive.
type UsageWindow struct {
	From time.Time
	To   time.Time
}

// LastDays is the window of the given number of days that ends now.
func LastDays(days int) UsageWindow {
	now := time.Now().UTC()
	return UsageWindow{From: now.AddDate(0, 0, -days), To: now}
}

// Days is the length of the window in days, rounded up.
func (w UsageWindow) Days() int {
	return int((w.To.Sub(w.From) + 24*time.Hour - 1) / (24 * time.Hour))
}

// AccountUsage is returned by GET /account/usage for the signed-in Candidate or Recruiter.
type AccountUsage struct {
	WindowDays int             `json:"window_days"`
	Role       string          `json:"role"`
	Quotas     []QuotaItem     `json:"quotas"`
	Candidate  *CandidateUsage `json:"candidate,omitempty"`
	Recruiter  *RecruiterUsage `json:"recruiter,omitempty"`
}

// AICostByTask summarizes billed AI usage for one task on an account (Admin only).
type AICostByTask struct {
	Task          string `json:"task"`
	Calls         int64  `json:"calls"`
	Succeeded     int64  `json:"succeeded"`
	Failed        int64  `json:"failed"`
	CostUSD       string `json:"cost_usd"`
	UnpricedCalls int64  `json:"unpriced_calls"`
}

// AdminAccountUsage is returned by GET /admin/users/:id/usage (Admin only).
type AdminAccountUsage struct {
	UserID               uuid.UUID       `json:"user_id"`
	Role                 string          `json:"role"`
	PlanTier             string          `json:"plan_tier"`
	WindowDays           int             `json:"window_days"`
	BilledCallsWindow    int64           `json:"billed_calls_in_window"`
	ActorCallsWindow     int64           `json:"actor_calls_in_window"`
	BilledCostUSD        string          `json:"billed_cost_usd_in_window"`
	AllTimeCostUSD       string          `json:"all_time_billed_cost_usd"`
	UnpricedCallsWindow  int64           `json:"unpriced_calls_in_window"`
	UnpricedCallsAllTime int64           `json:"unpriced_calls_all_time"`
	CoinsDeposited       int64           `json:"coins_deposited_in_window"`
	CoinsSpent           int64           `json:"coins_spent_in_window"`
	ByTask               []AICostByTask  `json:"by_task"`
	Quotas               []QuotaItem     `json:"quotas"`
	Candidate            *CandidateUsage `json:"candidate,omitempty"`
	Recruiter            *RecruiterUsage `json:"recruiter,omitempty"`
}
