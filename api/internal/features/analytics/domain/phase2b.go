package domain

import (
	"time"

	"github.com/google/uuid"
)

// ReusableBankCalibrationSummary aggregates library-wide calibration counts.
type ReusableBankCalibrationSummary struct {
	TotalActive         int32 `json:"total_active"`
	WithDataCount       int32 `json:"with_data_count"`
	NeedsAttentionCount int32 `json:"needs_attention_count"`
}

// ReusableQuestionCalibration holds anonymized empirical performance for one reusable question.
type ReusableQuestionCalibration struct {
	ReusableQuestionID uuid.UUID `json:"reusable_question_id"`
	Difficulty         string    `json:"difficulty"`
	SampleCount        int32     `json:"sample_count"`
	Status             string    `json:"status"` // insufficient_data | ready
	AvgScore           *float64  `json:"avg_score"`
	ScoreStddev        *float64  `json:"score_stddev"`
	SkipRate           *float64  `json:"skip_rate"`
	RepeatRate         *float64  `json:"repeat_rate"`
	AvgFollowUps       *float64  `json:"avg_follow_ups"`
	P50ThinkingMs      *int32    `json:"p50_thinking_ms"`
	CalibrationTags    []string  `json:"calibration_tags"`
}

// ReusableBankAnalytics is returned by GET /recruiter/question-bank/analytics.
type ReusableBankAnalytics struct {
	Summary ReusableBankCalibrationSummary `json:"summary"`
	Items   []ReusableQuestionCalibration  `json:"items"`
}

// InterviewTypeEconomics summarizes AI spend vs session count for practice or recruitment.
type InterviewTypeEconomics struct {
	Sessions       int64  `json:"sessions"`
	TotalAICostUSD string `json:"total_ai_cost_usd"`
	AvgAICostUSD   string `json:"avg_ai_cost_usd"`
	UnpricedCalls  int64  `json:"unpriced_calls"`
}

// PlanTierEconomics groups AI cost and coin spend by role and plan tier.
type PlanTierEconomics struct {
	PlanTier       string  `json:"plan_tier"`
	Role           string  `json:"role"`
	ActiveAccounts int64   `json:"active_accounts"`
	CoinsSpent     int64   `json:"coins_spent"`
	TotalAICostUSD string  `json:"total_ai_cost_usd"`
	UnpricedCalls  int64   `json:"unpriced_calls"`
	USDPer100Coins *string `json:"usd_per_100_coins"`
}

// InefficientAccount highlights accounts with high AI cost relative to coin spend.
type InefficientAccount struct {
	UserID         uuid.UUID `json:"user_id"`
	Name           string    `json:"name"`
	Email          string    `json:"email"`
	Role           string    `json:"role"`
	PlanTier       string    `json:"plan_tier"`
	TotalAICostUSD string    `json:"total_ai_cost_usd"`
	CoinsSpent     int64     `json:"coins_spent"`
	USDPer100Coins *string   `json:"usd_per_100_coins"`
}

// AdminUnitEconomics is returned by GET /admin/analytics/unit-economics.
type AdminUnitEconomics struct {
	WindowDays                int                               `json:"window_days"`
	ByInterviewType           map[string]InterviewTypeEconomics `json:"by_interview_type"`
	NonInterviewAICostUSD     string                            `json:"non_interview_ai_cost_usd"`
	NonInterviewUnpricedCalls int64                             `json:"non_interview_unpriced_calls"`
	ByPlanTier                []PlanTierEconomics               `json:"by_plan_tier"`
	TopInefficient            []InefficientAccount              `json:"top_inefficient_accounts"`
}

// OperationalAnomaly is one structured, i18n-friendly alert for Admin Overview.
type OperationalAnomaly struct {
	Code       string         `json:"code"`
	Severity   string         `json:"severity"` // warning | critical
	DetectedAt time.Time      `json:"detected_at"`
	Params     map[string]any `json:"params"`
	LinkPath   string         `json:"link_path"`
}

// AdminAnomalyFeed is returned by GET /admin/analytics/anomalies.
type AdminAnomalyFeed struct {
	GeneratedAt time.Time            `json:"generated_at"`
	Anomalies   []OperationalAnomaly `json:"anomalies"`
}

// VoiceHealthOverall summarizes platform-wide STT/TTS and room reliability.
type VoiceHealthOverall struct {
	TotalTurns        int64   `json:"total_turns"`
	VoiceTurns        int64   `json:"voice_turns"`
	STTFailureRate    float64 `json:"stt_failure_rate"`
	LowConfidenceRate float64 `json:"low_confidence_rate"`
	AvgRetakeCount    float64 `json:"avg_retake_count"`
	TextFallbackRate  float64 `json:"text_fallback_rate"`
	ReconnectRate     float64 `json:"reconnect_rate"`
	NudgeRate         float64 `json:"nudge_rate"`
}

// VoiceCatalogHealth summarizes repeat/friction metrics for one TTS voice (turn_count >= 10).
type VoiceCatalogHealth struct {
	VoiceID           uuid.UUID `json:"voice_id"`
	VoiceName         string    `json:"voice_name"`
	TurnCount         int64     `json:"turn_count"`
	RepeatRate        float64   `json:"repeat_rate"`
	LowConfidenceRate float64   `json:"low_confidence_rate"`
	AvgRetakeCount    float64   `json:"avg_retake_count"`
	ReconnectRate     float64   `json:"reconnect_rate"`
}

// AdminVoiceHealth is returned by GET /admin/analytics/voice-health.
type AdminVoiceHealth struct {
	WindowDays int                  `json:"window_days"`
	Overall    VoiceHealthOverall   `json:"overall"`
	ByVoice    []VoiceCatalogHealth `json:"by_voice"`
}
