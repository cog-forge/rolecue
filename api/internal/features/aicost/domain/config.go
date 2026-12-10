package domain

import (
	"time"

	"github.com/google/uuid"
)

// Price is one version of a rate: USD per UnitSize units of a meter, in force from EffectiveFrom. Versions are
// only ever added; on equal dates the newest wins.
type Price struct {
	ID            uuid.UUID `json:"id"`
	Provider      string    `json:"provider"`
	Model         string    `json:"model"`
	Meter         string    `json:"meter"`
	UnitSize      int64     `json:"unit_size"`
	USD           string    `json:"usd"`
	EffectiveFrom time.Time `json:"effective_from"`
	CreatedAt     time.Time `json:"created_at"`
	ByName        string    `json:"by_name"`
}

type PriceInput struct {
	Provider      string
	Model         string
	Meter         string
	UnitSize      int64
	USD           string
	EffectiveFrom time.Time
}

// RepriceRun records one recalculation of past calls.
type RepriceRun struct {
	ID          uuid.UUID `json:"id"`
	From        time.Time `json:"from"`
	Provider    *string   `json:"provider"`
	Model       *string   `json:"model"`
	RowsChanged int32     `json:"rows_changed"`
	TotalBefore string    `json:"total_before"`
	TotalAfter  string    `json:"total_after"`
	ByName      string    `json:"by_name"`
	CreatedAt   time.Time `json:"created_at"`
}

// FXRate converts USD to VND from EffectiveAt on.
type FXRate struct {
	ID          uuid.UUID `json:"id"`
	VNDPerUSD   string    `json:"vnd_per_usd"`
	EffectiveAt time.Time `json:"effective_at"`
	Source      string    `json:"source"`
	CreatedAt   time.Time `json:"created_at"`
	ByName      string    `json:"by_name"`
}

type FXInput struct {
	VNDPerUSD   string
	EffectiveAt time.Time
	Source      string
}

// Quota is a free allowance and how much of it this environment used in the current UTC period.
type Quota struct {
	Provider    string    `json:"provider"`
	Meter       string    `json:"meter"`
	Period      string    `json:"period"`
	Limit       string    `json:"limit"`
	Used        string    `json:"used"`
	PeriodStart time.Time `json:"period_start"`
}

type QuotaInput struct {
	Provider string
	Meter    string
	Period   string
	Limit    string
}

// Reconciliation is what a provider's bill says for a resource and period. EnvironmentOnly means the document
// covers this environment alone, so its amount can be shown as reconciled.
type Reconciliation struct {
	ID               uuid.UUID `json:"id"`
	Provider         string    `json:"provider"`
	Resource         string    `json:"resource"`
	PeriodStart      time.Time `json:"period_start"`
	PeriodEnd        time.Time `json:"period_end"`
	Amount           string    `json:"amount"`
	Currency         string    `json:"currency"`
	VNDPerUSD        *string   `json:"vnd_per_usd"`
	EnvironmentOnly  bool      `json:"environment_only"`
	Source           string    `json:"source"`
	DifferenceReason string    `json:"difference_reason"`
	CreatedAt        time.Time `json:"created_at"`
	ByName           string    `json:"by_name"`
}

type ReconciliationInput struct {
	Provider         string
	Resource         string
	PeriodStart      time.Time
	PeriodEnd        time.Time
	Amount           string
	Currency         string
	VNDPerUSD        *string
	EnvironmentOnly  bool
	Source           string
	DifferenceReason string
}
