package repository

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
)

// SaveThreshold appends a threshold; nil turns alerts off.
func (r *Repository) SaveThreshold(ctx context.Context, adminID uuid.UUID, usd *string) error {
	return wrap("save threshold", r.queries.InsertThreshold(ctx, InsertThresholdParams{Usd: usd, UpdatedBy: adminID}))
}

// CurrentThreshold returns the amount in force, or nil when none is.
func (r *Repository) CurrentThreshold(ctx context.Context) (*string, error) {
	usd, err := r.queries.CurrentThreshold(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return optional(usd), wrap("current threshold", err)
}

// ThresholdHistory returns the latest saves, newest first.
func (r *Repository) ThresholdHistory(ctx context.Context) ([]domain.ThresholdChange, error) {
	rows, err := r.queries.ThresholdHistory(ctx)
	if err != nil {
		return nil, wrap("threshold history", err)
	}
	history := make([]domain.ThresholdChange, 0, len(rows))
	for _, row := range rows {
		history = append(history, domain.ThresholdChange{FromUSD: optional(row.FromUsd), ToUSD: optional(row.ToUsd), ByName: row.ByName, At: row.CreatedAt.Time.UTC()})
	}
	return history, nil
}

// SpendBetween sums the priced calls sent in [from, to).
func (r *Repository) SpendBetween(ctx context.Context, from, to time.Time) (string, error) {
	total, err := r.queries.SpendBetween(ctx, SpendBetweenParams{FromAt: timestamp(from), ToAt: timestamp(to)})
	return total, wrap("spend", err)
}

// RaiseAlert records the alert of the month [from, to) when its total reached the threshold in force.
func (r *Repository) RaiseAlert(ctx context.Context, from, to time.Time) error {
	return wrap("raise alert", r.queries.RaiseAlert(ctx, RaiseAlertParams{
		ID: uuid.New(), Month: pgtype.Date{Time: from, Valid: true}, FromAt: timestamp(from), ToAt: timestamp(to),
	}))
}

// Alerts lists the latest alerts, newest month first.
func (r *Repository) Alerts(ctx context.Context) ([]domain.Alert, error) {
	rows, err := r.queries.ListAlerts(ctx)
	if err != nil {
		return nil, wrap("alerts", err)
	}
	alerts := make([]domain.Alert, 0, len(rows))
	for _, row := range rows {
		a := domain.Alert{ID: row.ID, Month: row.Month.Time, ThresholdUSD: row.ThresholdUsd, TotalUSD: row.TotalUsd, Incomplete: row.Incomplete, CreatedAt: row.CreatedAt.Time.UTC()}
		if row.WithdrawnAt.Valid {
			a.WithdrawnAt = new(row.WithdrawnAt.Time.UTC())
		}
		alerts = append(alerts, a)
	}
	return alerts, nil
}

func optional(v string) *string {
	if v == "" {
		return nil
	}
	return &v
}
