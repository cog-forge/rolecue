package domain

import (
	"time"

	"github.com/google/uuid"
)

// CostSummary is the overview of a range. VND fields are nil when a priced call has no exchange rate.
type CostSummary struct {
	Environment string     `json:"environment"`
	From        time.Time  `json:"from"`
	To          time.Time  `json:"to"`
	GeneratedAt time.Time  `json:"generated_at"`
	TotalUSD    string     `json:"total_usd"`
	TotalVND    *string    `json:"total_vnd"`
	Previous    Previous   `json:"previous"`
	Counts      Counts     `json:"counts"`
	TopDriver   *Driver    `json:"top_driver"`
	FX          *CurrentFX `json:"fx"`
	MixedFX     bool       `json:"mixed_fx"`
	Reconciled  *Amount    `json:"reconciled"`
}

// Previous is the period of the same elapsed length before the range. HasData is false when the ledger did not
// exist yet at its start.
type Previous struct {
	From     time.Time `json:"from"`
	To       time.Time `json:"to"`
	TotalUSD string    `json:"total_usd"`
	HasData  bool      `json:"has_data"`
}

// Counts say how complete a total is.
type Counts struct {
	Calls        int `json:"calls"`
	Pending      int `json:"pending"`
	Unknown      int `json:"unknown"`
	MissingUsage int `json:"missing_usage"`
	Unpriced     int `json:"unpriced"`
}

// Driver is what grew spend the most.
type Driver struct {
	Kind     string `json:"kind"`
	Key      string `json:"key"`
	DeltaUSD string `json:"delta_usd"`
}

type CurrentFX struct {
	VNDPerUSD   string    `json:"vnd_per_usd"`
	EffectiveAt time.Time `json:"effective_at"`
	Source      string    `json:"source"`
}

type Amount struct {
	USD string  `json:"usd"`
	VND *string `json:"vnd"`
}

type Bucket struct {
	Start    time.Time    `json:"start"`
	TotalUSD string       `json:"total_usd"`
	TotalVND *string      `json:"total_vnd"`
	Groups   []GroupSpend `json:"groups"`
}

type GroupSpend struct {
	Key string `json:"key"`
	USD string `json:"usd"`
}

// Group is one row of a breakdown. Quantity and Meter are set when grouping by meter.
type Group struct {
	Key      string  `json:"key"`
	Calls    int     `json:"calls"`
	USD      string  `json:"usd"`
	VND      *string `json:"vnd"`
	Quantity *string `json:"quantity"`
	Meter    *string `json:"meter"`
	Unknown  int     `json:"unknown"`
	Unpriced int     `json:"unpriced"`
}

type CallItem struct {
	ID          uuid.UUID  `json:"id"`
	OperationID uuid.UUID  `json:"operation_id"`
	SentAt      time.Time  `json:"sent_at"`
	FinishedAt  *time.Time `json:"finished_at"`
	Task        string     `json:"task"`
	InterviewID *uuid.UUID `json:"interview_id"`
	Provider    string     `json:"provider"`
	Model       string     `json:"model"`
	Region      string     `json:"region"`
	Status      string     `json:"status"`
	Reason      string     `json:"reason"`
	CostUSD     *string    `json:"cost_usd"`
	CostVND     *string    `json:"cost_vnd"`
}

type CallPage struct {
	Items    []CallItem `json:"items"`
	Total    int        `json:"total"`
	Page     int        `json:"page"`
	PageSize int        `json:"page_size"`
}

type MeterLine struct {
	Meter      string  `json:"meter"`
	Quantity   string  `json:"quantity"`
	UnitSize   *int64  `json:"unit_size"`
	USDPerUnit *string `json:"usd_per_unit"`
	CostUSD    *string `json:"cost_usd"`
}

type CallDetail struct {
	CallItem
	ProviderRequestID string      `json:"provider_request_id"`
	Meters            []MeterLine `json:"meters"`
}

// Forecast projects today's pace. State is ok, reached, no_spend_today, not_this_month or missing_price. With
// AtLeast, calls of unknown cost exist: spend is a lower bound and the time to the threshold an upper bound.
type Forecast struct {
	State              string    `json:"state"`
	AsOf               time.Time `json:"as_of"`
	MonthTotalUSD      string    `json:"month_total_usd"`
	TodayUSD           string    `json:"today_usd"`
	HourlyRateUSD      string    `json:"hourly_rate_usd"`
	DailyRateUSD       string    `json:"daily_rate_usd"`
	MonthEndUSD        *string   `json:"month_end_usd"`
	ThresholdUSD       *string   `json:"threshold_usd"`
	SecondsToThreshold *int64    `json:"seconds_to_threshold"`
	UnknownCalls       int       `json:"unknown_calls"`
	AtLeast            bool      `json:"at_least"`
	MonthTotalVND      *string   `json:"month_total_vnd"`
	TodayVND           *string   `json:"today_vnd"`
	DailyRateVND       *string   `json:"daily_rate_vnd"`
	MonthEndVND        *string   `json:"month_end_vnd"`
	ThresholdVND       *string   `json:"threshold_vnd"`
}

// ExportRow is one CSV line.
type ExportRow struct {
	CallItem
	VNDPerUSD string
	FXSource  string
	Basis     string // estimated or reconciled
}

// UsageCall is a stored call with the exchange rate in force when it was sent.
type UsageCall struct {
	CallItem
	ProviderRequestID string
	Deferred          bool
	VNDPerUSD         string
	FXSource          string
}

// UsageMeter is a stored meter with the price it used.
type UsageMeter struct {
	CallID uuid.UUID
	MeterLine
}

// Query selects stored calls. A zero field does not filter.
type Query struct {
	From        time.Time
	To          time.Time
	Provider    string
	Model       string
	Task        string
	InterviewID uuid.UUID
	ID          uuid.UUID
}
