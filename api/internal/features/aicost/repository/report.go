package repository

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
)

// Usage returns at most limit calls matching q, newest first.
func (r *Repository) Usage(ctx context.Context, q domain.Query, limit int32) ([]domain.UsageCall, error) {
	rows, err := r.queries.ListUsage(ctx, ListUsageParams{
		FromAt: timestamp(q.From), ToAt: timestamp(q.To), Provider: optional(q.Provider), Model: optional(q.Model),
		Task: optional(q.Task), InterviewID: optionalID(q.InterviewID), ID: optionalID(q.ID), MaxRows: limit,
	})
	if err != nil {
		return nil, wrap("usage", err)
	}
	calls := make([]domain.UsageCall, 0, len(rows))
	for _, row := range rows {
		call := domain.UsageCall{
			CallItem: domain.CallItem{
				ID: row.ID, OperationID: row.OperationID, SentAt: row.SentAt.Time.UTC(), Task: row.Task, InterviewID: row.InterviewID,
				Provider: row.Provider, Model: row.Model, Region: row.Region, Status: row.Status, Reason: row.Reason,
				CostUSD: optional(row.CostUsd), CostVND: optional(row.CostVnd),
			},
			ProviderRequestID: row.ProviderRequestID, Deferred: row.Deferred, VNDPerUSD: row.VndPerUsd, FXSource: row.FxSource,
		}
		if row.FinishedAt.Valid {
			call.FinishedAt = new(row.FinishedAt.Time.UTC())
		}
		calls = append(calls, call)
	}
	return calls, nil
}

// UsageMeters returns the meters of the calls matching q.
func (r *Repository) UsageMeters(ctx context.Context, q domain.Query) ([]domain.UsageMeter, error) {
	rows, err := r.queries.ListUsageMeters(ctx, ListUsageMetersParams{
		FromAt: timestamp(q.From), ToAt: timestamp(q.To), Provider: optional(q.Provider), Model: optional(q.Model),
		Task: optional(q.Task), InterviewID: optionalID(q.InterviewID), ID: optionalID(q.ID),
	})
	if err != nil {
		return nil, wrap("usage meters", err)
	}
	meters := make([]domain.UsageMeter, 0, len(rows))
	for _, row := range rows {
		line := domain.MeterLine{Meter: row.Meter, Quantity: row.Quantity, CostUSD: optional(row.CostUsd), USDPerUnit: optional(row.UsdPerUnit)}
		if row.UnitSize > 0 {
			line.UnitSize = new(row.UnitSize)
		}
		meters = append(meters, domain.UsageMeter{CallID: row.CallID, MeterLine: line})
	}
	return meters, nil
}

// HasUsageBy reports whether the ledger already existed at the instant.
func (r *Repository) HasUsageBy(ctx context.Context, at time.Time) (bool, error) {
	found, err := r.queries.HasUsageBy(ctx, timestamp(at))
	return found, wrap("first usage", err)
}

// FXInForce returns the exchange rate in force at the instant, or nil.
func (r *Repository) FXInForce(ctx context.Context, at time.Time) (*domain.CurrentFX, error) {
	row, err := r.queries.FXInForce(ctx, timestamp(at))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, wrap("fx in force", err)
	}
	return &domain.CurrentFX{VNDPerUSD: row.VndPerUsd, EffectiveAt: row.EffectiveAt.Time.UTC(), Source: row.Source}, nil
}

func optionalID(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}
