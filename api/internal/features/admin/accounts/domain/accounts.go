package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type Account struct {
	ID                          uuid.UUID       `json:"id"`
	Name                        string          `json:"name"`
	Email                       string          `json:"email"`
	Image                       *string         `json:"image"`
	Role                        string          `json:"role"`
	EmailVerified               bool            `json:"email_verified"`
	IsLocked                    bool            `json:"is_locked"`
	LockReason                  *string         `json:"lock_reason"`
	LockExpiresAt               *time.Time      `json:"lock_expires_at"`
	CoinBalance                 int32           `json:"coin_balance"`
	QuestionBankActiveCount     int64           `json:"question_bank_active_count"`
	QuestionBankLimit           int32           `json:"question_bank_limit"`
	QuestionBankCustomLimit     *int32          `json:"question_bank_custom_limit"`
	QuestionBankDefaultLimit    int32           `json:"question_bank_default_limit"`
	ActiveJobPostingsCount      int64           `json:"active_job_postings_count"`
	MaxActiveJobPostingsLimit   int32           `json:"max_active_job_postings_limit"`
	MaxActiveJobPostingsCustom  *int32          `json:"max_active_job_postings_custom"`
	MaxActiveJobPostingsDefault int32           `json:"max_active_job_postings_default"`
	InterviewSlotPriceCoins     int32           `json:"interview_slot_price_coins"`
	InterviewSlotPriceCustom    *int32          `json:"interview_slot_price_custom"`
	InterviewSlotPriceDefault   int32           `json:"interview_slot_price_default"`
	PracticePriceCoins          int32           `json:"practice_price_coins"`
	PracticePriceCustom         *int32          `json:"practice_price_custom"`
	PracticePriceDefault        int32           `json:"practice_price_default"`
	DailyAIActionsLimit         int32           `json:"daily_ai_actions_limit"`
	DailyAIActionsCustom        *int32          `json:"daily_ai_actions_custom"`
	DailyAIActionsDefault       int32           `json:"daily_ai_actions_default"`
	PlanTier                    *string         `json:"plan_tier"`
	FeatureFlags                map[string]bool `json:"feature_flags"`
	HasCustomConfig             bool            `json:"has_custom_config"`
	CreatedAt                   time.Time       `json:"created_at"`
	UpdatedAt                   time.Time       `json:"updated_at"`
}

func (a Account) Locked(now time.Time) bool {
	return a.IsLocked && (a.LockExpiresAt == nil || a.LockExpiresAt.After(now))
}

type ListFilter struct {
	Search string
	Filter string
	Role   string
	Status string
	Limit  int32
	Offset int64
}

type WalletAdjustRequest struct {
	Delta          int32  `json:"delta"`
	Reason         string `json:"reason"`
	IdempotencyKey string `json:"idempotency_key"`
}

type WalletAdjustResult struct {
	User          Account   `json:"user"`
	TransactionID uuid.UUID `json:"transaction_id"`
	Delta         int32     `json:"delta"`
	Replayed      bool      `json:"replayed"`
}

// UserConfigRequest carries the complete set of per-user overrides submitted by the Admin config form.
// Callers must send every override field: omitted or nil values intentionally reset the column to NULL
// (system default), and FeatureFlags replaces all admin-managed boolean flags.
type UserConfigRequest struct {
	QuestionBankLimit       *int32          `json:"question_bank_limit"`
	MaxActiveJobPostings    *int32          `json:"max_active_job_postings"`
	InterviewSlotPriceCoins *int32          `json:"interview_slot_price_coins"`
	PracticePriceCoins      *int32          `json:"practice_price_coins"`
	DailyAIActionsLimit     *int32          `json:"daily_ai_actions_limit"`
	PlanTier                *string         `json:"plan_tier"`
	FeatureFlags            map[string]bool `json:"feature_flags"`
	Reason                  string          `json:"reason,omitempty"`
}

type AuditLogEntry struct {
	ID             uuid.UUID       `json:"id"`
	ActorAdminID   uuid.UUID       `json:"actor_admin_id"`
	ActorAdminName string          `json:"actor_admin_name"`
	TargetUserID   uuid.UUID       `json:"target_user_id"`
	Action         string          `json:"action"`
	DeltaAmount    *int32          `json:"delta_amount"`
	BeforeState    json.RawMessage `json:"before_state"`
	AfterState     json.RawMessage `json:"after_state"`
	Reason         string          `json:"reason"`
	TransactionID  *uuid.UUID      `json:"transaction_id"`
	CreatedAt      time.Time       `json:"created_at"`
}

type List struct {
	Users []Account `json:"users"`
	Total int64     `json:"total"`
}

type LockRequest struct {
	Reason    string `json:"reason"`
	ExpiresIn *int64 `json:"expires_in,omitempty"`
}

type Notification struct {
	Status string `json:"status"`
}

type Transition struct {
	User         Account      `json:"user"`
	Changed      bool         `json:"changed"`
	Notification Notification `json:"notification"`
}
