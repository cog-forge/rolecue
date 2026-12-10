// Package domain holds the Admin's view of AI cost. Money is decimal text so no float ever rounds it.
package domain

import (
	"time"

	"github.com/google/uuid"
)

// Threshold is the monthly amount in force (nil: alerts are off) and how this month stands against it.
type Threshold struct {
	USD           *string           `json:"usd"`
	VND           *string           `json:"vnd"`
	MonthTotalUSD string            `json:"month_total_usd"`
	Reached       bool              `json:"reached"`
	History       []ThresholdChange `json:"history"`
}

// ThresholdChange is one save: the amount before and after, who saved it and when.
type ThresholdChange struct {
	FromUSD *string   `json:"from_usd"`
	ToUSD   *string   `json:"to_usd"`
	ByName  string    `json:"by_name"`
	At      time.Time `json:"at"`
}

// Alert says a month's recorded spend reached the threshold. Incomplete means calls without a known cost
// existed then, so the total may be higher. A recalculation withdraws an alert that no longer holds.
type Alert struct {
	ID           uuid.UUID  `json:"id"`
	Month        time.Time  `json:"month"`
	ThresholdUSD string     `json:"threshold_usd"`
	TotalUSD     string     `json:"total_usd"`
	Incomplete   bool       `json:"incomplete"`
	CreatedAt    time.Time  `json:"created_at"`
	WithdrawnAt  *time.Time `json:"withdrawn_at"`
}
