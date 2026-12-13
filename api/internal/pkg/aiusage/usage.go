// Package aiusage is the boundary every billable AI provider call crosses (KAN-396). An adapter starts a
// call right before it sends the request and finishes it with what the provider billed; a Store keeps the
// ledger. Only metadata passes through: never a prompt, a transcript, media or a provider's error text.
package aiusage

import (
	"context"
	"net/http"
	"slices"
	"time"

	"github.com/google/uuid"
)

// Meter is a unit a provider bills.
type Meter string

const (
	InputTokens             Meter = "input_tokens"
	CachedInputTokens       Meter = "cached_input_tokens"
	OutputTokens            Meter = "output_tokens"
	AudioSeconds            Meter = "audio_seconds"
	Characters              Meter = "characters"
	VideoSeconds            Meter = "video_seconds"
	ContextualizationTokens Meter = "contextualization_tokens"
)

// Quantity is an amount of one meter, in thousandths so audio milliseconds stay exact. RateProvider and
// RateModel name the price to use when it is not the call's own (model tokens billed inside a video analysis).
type Quantity struct {
	Meter        Meter
	Thousandths  int64
	RateProvider string
	RateModel    string
}

// Count is a whole number of units. A negative count is nothing.
func Count(m Meter, n int64) Quantity { return Quantity{Meter: m, Thousandths: max(n, 0) * 1000} }

// Duration is a length of time in seconds, to the millisecond. A negative duration is nothing.
func Duration(m Meter, d time.Duration) Quantity {
	return Quantity{Meter: m, Thousandths: max(d.Milliseconds(), 0)}
}

// Status is where one call stands.
type Status string

const (
	StatusSent         Status = "sent"
	StatusSucceeded    Status = "succeeded"
	StatusFailed       Status = "failed"        // the provider refused it: not billed
	StatusUnknown      Status = "unknown"       // sent, and whether it was billed is not known
	StatusMissingUsage Status = "missing_usage" // answered without saying what it billed
)

// Call is one request to a provider. OperationID joins the attempts of one task (retries and fallback).
// ActorUserID is the account that triggered the call; BilledUserID is the account financially responsible
// for it (for example, the Recruiter on a recruitment interview, or uuid.Nil for system/admin operations).
type Call struct {
	ID           uuid.UUID
	OperationID  uuid.UUID
	InterviewID  uuid.UUID // uuid.Nil when the call belongs to no interview
	ActorUserID  uuid.UUID // uuid.Nil when no user triggered the call
	BilledUserID uuid.UUID // uuid.Nil for system/admin operations
	Task         string
	Provider     string
	Model        string
	Region       string
	Ref          string
	SentAt       time.Time
}

// Result is what an adapter knows after the request. Quantities are only what the provider billed.
type Result struct {
	Err               error
	HTTPStatus        int
	Reason            string
	ProviderRequestID string
	Quantities        []Quantity
}

// Completion closes a call in the ledger.
type Completion struct {
	Call              Call
	Status            Status
	Reason            string
	ProviderRequestID string
	FinishedAt        time.Time
	Quantities        []Quantity
}

// StatusFor classifies a result. Billed quantities count even when the reply was rejected afterwards; a 4xx
// (429 included) is a refusal; anything else that failed may still have been billed.
func StatusFor(r Result) Status {
	switch {
	case slices.ContainsFunc(r.Quantities, func(q Quantity) bool { return q.Thousandths > 0 }):
		return StatusSucceeded
	case r.HTTPStatus >= 400 && r.HTTPStatus < 500 && r.HTTPStatus != http.StatusRequestTimeout:
		return StatusFailed
	case r.Err != nil:
		return StatusUnknown
	default:
		return StatusMissingUsage
	}
}

// Store keeps the ledger. Finish inserts a call it has not seen and does nothing to one already finished.
type Store interface {
	Insert(ctx context.Context, c Call) error
	Finish(ctx context.Context, c Completion) error
	Defer(ctx context.Context, id uuid.UUID, ref string) error
	FindByRef(ctx context.Context, ref string) (Call, bool, error)
}
