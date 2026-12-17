package repository

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
)

// farFuture bounds a total over every call from a date on.
var farFuture = time.Date(9999, 1, 1, 0, 0, 0, 0, time.UTC)

// repriceTimeout replaces the pool statement_timeout inside a repricing transaction: it rewrites every
// metered call since a date, which grows with usage.
const repriceTimeout = `SET LOCAL statement_timeout = '5min'`

// AddPrice appends a price version and prices the calls that had none, in one transaction.
func (r *Repository) AddPrice(ctx context.Context, adminID uuid.UUID, in domain.PriceInput) (domain.Price, error) {
	var price domain.Price
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if _, err := tx.Exec(ctx, repriceTimeout); err != nil {
			return err
		}
		if err := q.LockRepricing(ctx); err != nil {
			return err
		}
		row, err := q.InsertPrice(ctx, InsertPriceParams{
			Provider: in.Provider, Model: in.Model, Meter: in.Meter, UnitSize: in.UnitSize, Usd: in.USD,
			EffectiveFrom: timestamp(in.EffectiveFrom), CreatedBy: &adminID,
		})
		if err != nil {
			return err
		}
		if _, err := reprice(ctx, q, RepriceMetersParams{FromAt: timestamp(time.Time{}), OnlyUnpriced: true}); err != nil {
			return err
		}
		name, err := q.UserName(ctx, adminID)
		price = domain.Price{ID: row.ID, Provider: row.Provider, Model: row.Model, Meter: row.Meter, UnitSize: row.UnitSize, USD: row.Usd,
			EffectiveFrom: row.EffectiveFrom.Time.UTC(), CreatedAt: row.CreatedAt.Time.UTC(), ByName: name}
		return err
	})
	return price, wrap("add price", err)
}

// reprice prices meters and refreshes the cost of every call it changed, returning how many calls that was.
func reprice(ctx context.Context, q *Queries, params RepriceMetersParams) (int, error) {
	changed, err := q.RepriceMeters(ctx, params)
	if err != nil || len(changed) == 0 {
		return 0, err
	}
	seen := map[uuid.UUID]bool{}
	var ids []uuid.UUID
	for _, id := range changed {
		if !seen[id] {
			seen[id], ids = true, append(ids, id)
		}
	}
	return len(ids), q.RefreshCallCosts(ctx, ids)
}

// Recalculate prices every call sent since from again, records the run and withdraws the alerts it disproved.
func (r *Repository) Recalculate(ctx context.Context, adminID uuid.UUID, from time.Time, provider, model *string) (domain.RepriceRun, error) {
	run := domain.RepriceRun{From: from.UTC(), Provider: provider, Model: model}
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if _, err := tx.Exec(ctx, repriceTimeout); err != nil {
			return err
		}
		if err := q.LockRepricing(ctx); err != nil {
			return err
		}
		span := SpendBetweenParams{FromAt: timestamp(from), ToAt: timestamp(farFuture)}
		before, err := q.SpendBetween(ctx, span)
		if err != nil {
			return err
		}
		rows, err := reprice(ctx, q, RepriceMetersParams{FromAt: timestamp(from), Provider: provider, Model: model})
		if err != nil {
			return err
		}
		after, err := q.SpendBetween(ctx, span)
		if err != nil {
			return err
		}
		y, m, _ := from.UTC().Date()
		if err := q.WithdrawAlerts(ctx, pgtype.Date{Time: time.Date(y, m, 1, 0, 0, 0, 0, time.UTC), Valid: true}); err != nil {
			return err
		}
		row, err := q.InsertRepriceRun(ctx, InsertRepriceRunParams{
			FromAt: timestamp(from), Provider: provider, Model: model, RowsChanged: int32(rows), TotalBefore: before, TotalAfter: after, RunBy: adminID,
		})
		if err != nil {
			return err
		}
		run.ID, run.CreatedAt, run.RowsChanged, run.TotalBefore, run.TotalAfter = row.ID, row.CreatedAt.Time.UTC(), int32(rows), before, after
		run.ByName, err = q.UserName(ctx, adminID)
		return err
	})
	return run, wrap("recalculate", err)
}

func (r *Repository) Prices(ctx context.Context) ([]domain.Price, error) {
	rows, err := r.queries.ListPrices(ctx)
	prices := make([]domain.Price, 0, len(rows))
	for _, row := range rows {
		prices = append(prices, domain.Price{ID: row.ID, Provider: row.Provider, Model: row.Model, Meter: row.Meter, UnitSize: row.UnitSize,
			USD: row.Usd, EffectiveFrom: row.EffectiveFrom.Time.UTC(), CreatedAt: row.CreatedAt.Time.UTC(), ByName: row.ByName})
	}
	return prices, wrap("prices", err)
}

func (r *Repository) RepriceRuns(ctx context.Context) ([]domain.RepriceRun, error) {
	rows, err := r.queries.ListRepriceRuns(ctx)
	runs := make([]domain.RepriceRun, 0, len(rows))
	for _, row := range rows {
		runs = append(runs, domain.RepriceRun{ID: row.ID, From: row.FromAt.Time.UTC(), Provider: row.Provider, Model: row.Model,
			RowsChanged: row.RowsChanged, TotalBefore: row.TotalBefore, TotalAfter: row.TotalAfter, ByName: row.ByName, CreatedAt: row.CreatedAt.Time.UTC()})
	}
	return runs, wrap("reprice runs", err)
}

func (r *Repository) AddFXRate(ctx context.Context, adminID uuid.UUID, in domain.FXInput) (domain.FXRate, error) {
	row, err := r.queries.InsertFXRate(ctx, InsertFXRateParams{VndPerUsd: in.VNDPerUSD, EffectiveAt: timestamp(in.EffectiveAt), Source: in.Source, CreatedBy: &adminID})
	if err != nil {
		return domain.FXRate{}, wrap("add fx rate", err)
	}
	name, err := r.queries.UserName(ctx, adminID)
	return domain.FXRate{ID: row.ID, VNDPerUSD: row.VndPerUsd, EffectiveAt: row.EffectiveAt.Time.UTC(), Source: row.Source,
		CreatedAt: row.CreatedAt.Time.UTC(), ByName: name}, wrap("add fx rate", err)
}

func (r *Repository) FXRates(ctx context.Context) ([]domain.FXRate, error) {
	rows, err := r.queries.ListFXRates(ctx)
	rates := make([]domain.FXRate, 0, len(rows))
	for _, row := range rows {
		rates = append(rates, domain.FXRate{ID: row.ID, VNDPerUSD: row.VndPerUsd, EffectiveAt: row.EffectiveAt.Time.UTC(), Source: row.Source,
			CreatedAt: row.CreatedAt.Time.UTC(), ByName: row.ByName})
	}
	return rates, wrap("fx rates", err)
}

func (r *Repository) SetQuota(ctx context.Context, adminID uuid.UUID, in domain.QuotaInput) error {
	return wrap("set quota", r.queries.UpsertQuota(ctx, UpsertQuotaParams{
		Provider: in.Provider, Meter: in.Meter, Period: in.Period, LimitQuantity: in.Limit, UpdatedBy: &adminID,
	}))
}

// Quotas returns every allowance with what was used in the UTC day or month containing now.
func (r *Repository) Quotas(ctx context.Context, now time.Time) ([]domain.Quota, error) {
	y, m, d := now.UTC().Date()
	day, month := time.Date(y, m, d, 0, 0, 0, 0, time.UTC), time.Date(y, m, 1, 0, 0, 0, 0, time.UTC)
	rows, err := r.queries.ListQuotas(ctx, ListQuotasParams{
		DayStart: timestamp(day), DayEnd: timestamp(day.AddDate(0, 0, 1)),
		MonthStart: timestamp(month), MonthEnd: timestamp(month.AddDate(0, 1, 0)),
	})
	quotas := make([]domain.Quota, 0, len(rows))
	for _, row := range rows {
		quota := domain.Quota{Provider: row.Provider, Meter: row.Meter, Period: row.Period, Limit: row.LimitQuantity, Used: row.Used, PeriodStart: month}
		if row.Period == "day" {
			quota.PeriodStart = day
		}
		quotas = append(quotas, quota)
	}
	return quotas, wrap("quotas", err)
}

func (r *Repository) AddReconciliation(ctx context.Context, adminID uuid.UUID, in domain.ReconciliationInput) (domain.Reconciliation, error) {
	row, err := r.queries.InsertReconciliation(ctx, InsertReconciliationParams{
		Provider: in.Provider, Resource: in.Resource, PeriodStart: date(in.PeriodStart), PeriodEnd: date(in.PeriodEnd),
		Amount: in.Amount, Currency: in.Currency, VndPerUsd: in.VNDPerUSD, EnvironmentOnly: in.EnvironmentOnly,
		Source: in.Source, DifferenceReason: in.DifferenceReason, CreatedBy: adminID,
	})
	if err != nil {
		return domain.Reconciliation{}, wrap("add reconciliation", err)
	}
	name, err := r.queries.UserName(ctx, adminID)
	return domain.Reconciliation{
		ID: row.ID, Provider: in.Provider, Resource: in.Resource, PeriodStart: in.PeriodStart, PeriodEnd: in.PeriodEnd,
		Amount: row.Amount, Currency: in.Currency, VNDPerUSD: optional(row.VndPerUsd), EnvironmentOnly: in.EnvironmentOnly,
		Source: in.Source, DifferenceReason: in.DifferenceReason, CreatedAt: row.CreatedAt.Time.UTC(), ByName: name,
	}, wrap("add reconciliation", err)
}

func (r *Repository) Reconciliations(ctx context.Context) ([]domain.Reconciliation, error) {
	rows, err := r.queries.ListReconciliations(ctx)
	records := make([]domain.Reconciliation, 0, len(rows))
	for _, row := range rows {
		records = append(records, domain.Reconciliation{
			ID: row.ID, Provider: row.Provider, Resource: row.Resource, PeriodStart: row.PeriodStart.Time, PeriodEnd: row.PeriodEnd.Time,
			Amount: row.Amount, Currency: row.Currency, VNDPerUSD: optional(row.VndPerUsd), EnvironmentOnly: row.EnvironmentOnly,
			Source: row.Source, DifferenceReason: row.DifferenceReason, CreatedAt: row.CreatedAt.Time.UTC(), ByName: row.ByName,
		})
	}
	return records, wrap("reconciliations", err)
}

func date(t time.Time) pgtype.Date { return pgtype.Date{Time: t.UTC(), Valid: true} }
