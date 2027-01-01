// Package bizsettings holds the business numbers an Admin may change without a deploy: coin prices, interview
// content sizes and session lifecycle timeouts. Values is the full set, Validate is the one place that knows
// the bounds (the CHECK constraints of migration 000041 repeat them), and a Source hands the current Values to
// the services that used to read a constant or a startup env value.
package bizsettings

import (
	"fmt"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// Code defaults of the settings that were constants before this feature. The services' own legacy constants
// keep the same numbers; provider tests assert they agree.
const (
	DefaultPracticePriceCoins         int32 = 5
	DefaultInventorySlotPriceCoins    int32 = 1
	DefaultInterviewSlotPriceCoins    int32 = 20 // 4x practice price to align with recruitment AI + video analysis cost
	DefaultMarketplaceMinPriceCoins   int32 = 1
	DefaultMarketplaceMaxPriceCoins   int32 = 1_000_000
	DefaultCoreQuestions              int32 = 8
	DefaultMinQuestionsPerTopic       int32 = 5
	DefaultAbandonedSessionMinutes    int32 = 15
	DefaultStaleRecordingGraceMinutes int32 = 5
	DefaultReusableQuestionBankLimit  int32 = 100
	DefaultMaxActiveJobPostings       int32 = 20
	DefaultDailyAIActionsLimit        int32 = 100
	// DefaultClarificationsPerQuestion and DefaultClarificationsPerSession cap the model rephrasings of a practice
	// session (KAN-414).
	DefaultClarificationsPerQuestion int32 = 2
	DefaultClarificationsPerSession  int32 = 8
)

// Bound is the inclusive range one setting accepts.
type Bound struct{ Min, Max int32 }

// The inclusive bounds. The marketplace maximum is also bounded below by the minimum (see Validate).
var (
	PracticePriceBound             = Bound{Min: 0, Max: 1000}      // 0 is a free practice session
	SlotPriceBound                 = Bound{Min: 1, Max: 1000}      // the ledger refuses a zero amount
	MarketplaceMinBound            = Bound{Min: 1, Max: 1_000_000} // avatar_listings_price_chk caps a price at 1000000
	MarketplaceMaxBound            = Bound{Min: 1, Max: 1_000_000}
	CoreQuestionsBound             = Bound{Min: 1, Max: int32(config.MaxInterviewQuestionLimit)}
	FollowUpsBound                 = Bound{Min: 1, Max: int32(config.MaxInterviewFollowUpLimit)} // follow-ups cannot be off (KAN-392)
	QuestionBankSizeBound          = Bound{Min: 5, Max: int32(config.MaxQuestionBankSize)}
	MinPerTopicBound               = Bound{Min: 5, Max: 20} // 5 is the Roadmap scoring window
	AbandonMinutesBound            = Bound{Min: 1, Max: 24 * 60}
	StaleGraceBound                = Bound{Min: 1, Max: 60}
	ReusableQuestionBankLimitBound = Bound{Min: 1, Max: 50_000}
	MaxActiveJobPostingsBound      = Bound{Min: 1, Max: 1_000}
	DailyAIActionsLimitBound       = Bound{Min: 1, Max: 10_000}
	ClarificationsPerQuestionBound = Bound{Min: 0, Max: 5}  // 0 switches model rephrasing off
	ClarificationsPerSessionBound  = Bound{Min: 0, Max: 50} // 0 switches model rephrasing off
)

// Values is the complete set of business settings. Every field is a whole number except the switches
// AdaptiveInterview and VoiceInterrupt;
// the timeouts are in minutes.
type Values struct {
	PracticePriceCoins         int32 `json:"practice_price_coins"`
	InventorySlotPriceCoins    int32 `json:"inventory_slot_price_coins"`
	InterviewSlotPriceCoins    int32 `json:"interview_slot_price_coins"`
	MarketplaceMinPriceCoins   int32 `json:"marketplace_min_price_coins"`
	MarketplaceMaxPriceCoins   int32 `json:"marketplace_max_price_coins"`
	CoreQuestions              int32 `json:"core_questions"`
	FollowUpsPerQuestion       int32 `json:"follow_ups_per_question"`
	QuestionBankSize           int32 `json:"question_bank_size"`
	MinQuestionsPerTopic       int32 `json:"min_questions_per_topic"`
	AbandonedSessionMinutes    int32 `json:"abandoned_session_minutes"`
	StaleRecordingGraceMinutes int32 `json:"stale_recording_grace_minutes"`
	ReusableQuestionBankLimit  int32 `json:"reusable_question_bank_limit"`
	MaxActiveJobPostings       int32 `json:"max_active_job_postings"`
	DailyAIActionsLimit        int32 `json:"daily_ai_actions_limit"`
	// ClarificationsPerQuestion and ClarificationsPerSession cap the model rephrasings a practice Candidate can ask
	// of one question and of one session (KAN-414). Beyond a cap Clarify replays the last rephrasing.
	ClarificationsPerQuestion int32 `json:"clarifications_per_question"`
	ClarificationsPerSession  int32 `json:"clarifications_per_session"`
	// AdaptiveInterview is the Admin's kill switch for the early stop (KAN-392, on by default): off, a session
	// asks every core question whatever its steering signals say. The signals are stored either way.
	AdaptiveInterview bool `json:"adaptive_interview"`
	// VoiceInterrupt lets a practice Candidate interrupt the interviewer by voice through Azure Voice Live
	// (KAN-419). Off by default: it spends Voice Live audio.
	VoiceInterrupt bool `json:"voice_interrupt_enabled"`
}

// AbandonTimeout is how long an unfinished interview may sit idle before it is ended.
func (v Values) AbandonTimeout() time.Duration {
	return time.Duration(v.AbandonedSessionMinutes) * time.Minute
}

// StaleRecordingGrace is how long a completed recruitment interview may wait for its recording upload.
func (v Values) StaleRecordingGrace() time.Duration {
	return time.Duration(v.StaleRecordingGraceMinutes) * time.Minute
}

// Defaults are the values in force until an Admin saves: the startup config where a setting used to be an env
// value (an unset or zero config value falls back to the code default), otherwise the code default. A value
// the config validation already accepted is carried over as is, so an unsaved deployment behaves exactly as
// before; durations below a minute round up to one minute.
func Defaults(cfg *config.Config) Values {
	v := Values{
		PracticePriceCoins:         DefaultPracticePriceCoins,
		InventorySlotPriceCoins:    DefaultInventorySlotPriceCoins,
		InterviewSlotPriceCoins:    DefaultInterviewSlotPriceCoins,
		MarketplaceMinPriceCoins:   DefaultMarketplaceMinPriceCoins,
		MarketplaceMaxPriceCoins:   DefaultMarketplaceMaxPriceCoins,
		CoreQuestions:              DefaultCoreQuestions,
		FollowUpsPerQuestion:       1,
		QuestionBankSize:           50,
		MinQuestionsPerTopic:       DefaultMinQuestionsPerTopic,
		AbandonedSessionMinutes:    DefaultAbandonedSessionMinutes,
		StaleRecordingGraceMinutes: DefaultStaleRecordingGraceMinutes,
		ReusableQuestionBankLimit:  DefaultReusableQuestionBankLimit,
		MaxActiveJobPostings:       DefaultMaxActiveJobPostings,
		DailyAIActionsLimit:        DefaultDailyAIActionsLimit,
		ClarificationsPerQuestion:  DefaultClarificationsPerQuestion,
		ClarificationsPerSession:   DefaultClarificationsPerSession,
		AdaptiveInterview:          true,
	}
	if cfg == nil {
		return v
	}
	if cfg.Interview.QuestionLimit > 0 {
		v.CoreQuestions = int32(cfg.Interview.QuestionLimit)
	}
	// Follow-ups can no longer be turned off (KAN-392): a startup limit of zero still asks one.
	v.FollowUpsPerQuestion = max(int32(cfg.Interview.FollowUpLimit), 1)
	// Zero is a real value here too (question bank generation off); an Admin save must pick 5 to 100.
	v.QuestionBankSize = int32(cfg.QuestionBank.Size)
	if m := minutesCeil(cfg.Jobs.AbandonedSessions.Timeout); m > 0 {
		v.AbandonedSessionMinutes = m
	}
	if m := minutesCeil(cfg.Jobs.StaleRecordings.Grace); m > 0 {
		v.StaleRecordingGraceMinutes = m
	}
	return v
}

func minutesCeil(d time.Duration) int32 {
	if d <= 0 {
		return 0
	}
	return int32((d + time.Minute - 1) / time.Minute)
}

// Field names one setting for validation errors and the Admin API.
type Field struct {
	Key   string
	Bound Bound
	value func(Values) int32
}

// Fields lists every setting with its bound, in the order the Admin sees them.
func Fields() []Field {
	return []Field{
		{"practice_price_coins", PracticePriceBound, func(v Values) int32 { return v.PracticePriceCoins }},
		{"inventory_slot_price_coins", SlotPriceBound, func(v Values) int32 { return v.InventorySlotPriceCoins }},
		{"interview_slot_price_coins", SlotPriceBound, func(v Values) int32 { return v.InterviewSlotPriceCoins }},
		{"marketplace_min_price_coins", MarketplaceMinBound, func(v Values) int32 { return v.MarketplaceMinPriceCoins }},
		{"marketplace_max_price_coins", MarketplaceMaxBound, func(v Values) int32 { return v.MarketplaceMaxPriceCoins }},
		{"core_questions", CoreQuestionsBound, func(v Values) int32 { return v.CoreQuestions }},
		{"follow_ups_per_question", FollowUpsBound, func(v Values) int32 { return v.FollowUpsPerQuestion }},
		{"question_bank_size", QuestionBankSizeBound, func(v Values) int32 { return v.QuestionBankSize }},
		{"min_questions_per_topic", MinPerTopicBound, func(v Values) int32 { return v.MinQuestionsPerTopic }},
		{"abandoned_session_minutes", AbandonMinutesBound, func(v Values) int32 { return v.AbandonedSessionMinutes }},
		{"stale_recording_grace_minutes", StaleGraceBound, func(v Values) int32 { return v.StaleRecordingGraceMinutes }},
		{"reusable_question_bank_limit", ReusableQuestionBankLimitBound, func(v Values) int32 { return v.ReusableQuestionBankLimit }},
		{"max_active_job_postings", MaxActiveJobPostingsBound, func(v Values) int32 { return v.MaxActiveJobPostings }},
		{"daily_ai_actions_limit", DailyAIActionsLimitBound, func(v Values) int32 { return v.DailyAIActionsLimit }},
		{"clarifications_per_question", ClarificationsPerQuestionBound, func(v Values) int32 { return v.ClarificationsPerQuestion }},
		{"clarifications_per_session", ClarificationsPerSessionBound, func(v Values) int32 { return v.ClarificationsPerSession }},
	}
}

// Value reads the field from the values.
func (f Field) Value(v Values) int32 { return f.value(v) }

// Validate checks every bound and the one cross-field rule (the marketplace minimum may not exceed its
// maximum). It names the first offending field.
func (v Values) Validate() error {
	for _, f := range Fields() {
		if got := f.Value(v); got < f.Bound.Min || got > f.Bound.Max {
			return apperror.New(apperror.CodeValidation, fmt.Sprintf("%s must be between %d and %d", f.Key, f.Bound.Min, f.Bound.Max))
		}
	}
	if v.MarketplaceMinPriceCoins > v.MarketplaceMaxPriceCoins {
		return apperror.New(apperror.CodeValidation, "marketplace_min_price_coins must not exceed marketplace_max_price_coins")
	}
	// An interview and a Roadmap topic both draw from one question bank, so neither can ask for more than it holds.
	if v.CoreQuestions > v.QuestionBankSize {
		return apperror.New(apperror.CodeValidation, "core_questions must not exceed question_bank_size")
	}
	if v.MinQuestionsPerTopic > v.QuestionBankSize {
		return apperror.New(apperror.CodeValidation, "min_questions_per_topic must not exceed question_bank_size")
	}
	if v.ClarificationsPerQuestion > v.ClarificationsPerSession {
		return apperror.New(apperror.CodeValidation, "clarifications_per_question must not exceed clarifications_per_session")
	}
	return nil
}

// Prices is the public subset: what a user is charged and the range a marketplace seller may price within. The
// public pages and the signed-in product read it so the number on a button is the number the API charges.
type Prices struct {
	PracticeCoins       int32 `json:"practice_coins"`
	InterviewSlotCoins  int32 `json:"interview_slot_coins"`
	AvatarSlotCoins     int32 `json:"avatar_slot_coins"`
	MarketplaceMinCoins int32 `json:"marketplace_min_coins"`
	MarketplaceMaxCoins int32 `json:"marketplace_max_coins"`
}

// Prices returns the coin prices and the marketplace price range users see.
func (v Values) Prices() Prices {
	return Prices{
		PracticeCoins: v.PracticePriceCoins, InterviewSlotCoins: v.InterviewSlotPriceCoins, AvatarSlotCoins: v.InventorySlotPriceCoins,
		MarketplaceMinCoins: v.MarketplaceMinPriceCoins, MarketplaceMaxCoins: v.MarketplaceMaxPriceCoins,
	}
}
