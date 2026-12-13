// Package repository stores the AI cost ledger and its configuration in PostgreSQL. Money stays numeric in the
// database and leaves it as decimal text.
package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

type Repository struct {
	pool    *pgxpool.Pool
	queries *Queries
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool, queries: New(pool)}
}

var _ aiusage.Store = (*Repository)(nil)

// Insert stores a call as sent. A call already there is left alone.
func (r *Repository) Insert(ctx context.Context, c aiusage.Call) error {
	return wrap("insert call", r.queries.InsertCall(ctx, insertParams(c)))
}

// Finish closes a call and prices its quantities, storing it first when the sent row is missing. A call
// already closed is not touched.
func (r *Repository) Finish(ctx context.Context, done aiusage.Completion) error {
	return wrap("finish call", pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if err := q.InsertCall(ctx, insertParams(done.Call)); err != nil {
			return err
		}
		closed, err := q.CloseCall(ctx, CloseCallParams{
			ID: done.Call.ID, Status: string(done.Status), Reason: done.Reason,
			ProviderRequestID: done.ProviderRequestID, FinishedAt: timestamp(done.FinishedAt),
		})
		if err != nil || closed == 0 {
			return err
		}
		line := int16(0)
		for _, quantity := range done.Quantities {
			if quantity.Thousandths <= 0 {
				continue
			}
			line++
			if err := q.InsertPricedMeter(ctx, meterParams(done.Call, quantity, line)); err != nil {
				return err
			}
		}
		return q.SetCallCost(ctx, done.Call.ID)
	}))
}

// Defer keeps an open call findable by an external operation key.
func (r *Repository) Defer(ctx context.Context, id uuid.UUID, ref string) error {
	return wrap("defer call", r.queries.SetCallRef(ctx, SetCallRefParams{ID: id, Ref: &ref}))
}

// FindByRef returns the call stored under an operation key.
func (r *Repository) FindByRef(ctx context.Context, ref string) (aiusage.Call, bool, error) {
	row, err := r.queries.FindCallByRef(ctx, &ref)
	if errors.Is(err, pgx.ErrNoRows) {
		return aiusage.Call{}, false, nil
	}
	if err != nil {
		return aiusage.Call{}, false, wrap("find call", err)
	}
	c := aiusage.Call{
		ID: row.ID, OperationID: row.OperationID, Task: row.Task, Provider: row.Provider, Model: row.Model,
		Region: row.Region, Ref: ref, SentAt: row.SentAt.Time.UTC(),
	}
	if row.InterviewID != nil {
		c.InterviewID = *row.InterviewID
	}
	if row.ActorUserID != nil {
		c.ActorUserID = *row.ActorUserID
	}
	if row.BilledUserID != nil {
		c.BilledUserID = *row.BilledUserID
	}
	return c, true, nil
}

func insertParams(c aiusage.Call) InsertCallParams {
	p := InsertCallParams{
		ID: c.ID, OperationID: c.OperationID, Task: c.Task, Provider: c.Provider, Model: c.Model,
		Region: c.Region, SentAt: timestamp(c.SentAt),
	}
	if c.InterviewID != uuid.Nil {
		p.InterviewID = &c.InterviewID
	}
	if c.ActorUserID != uuid.Nil {
		p.ActorUserID = &c.ActorUserID
	}
	if c.BilledUserID != uuid.Nil {
		p.BilledUserID = &c.BilledUserID
	}
	return p
}

// meterParams resolves which price a quantity takes. Cached input without a price of its own is charged as
// input, which can only overstate the estimate.
func meterParams(c aiusage.Call, q aiusage.Quantity, line int16) InsertPricedMeterParams {
	p := InsertPricedMeterParams{
		CallID: c.ID, Line: line, Meter: string(q.Meter), RateProvider: q.RateProvider, RateModel: q.RateModel,
		Thousandths: q.Thousandths, Meters: []string{string(q.Meter)}, SentAt: timestamp(c.SentAt),
	}
	if p.RateProvider == "" {
		p.RateProvider = c.Provider
	}
	if p.RateModel == "" {
		p.RateModel = c.Model
	}
	if q.Meter == aiusage.CachedInputTokens {
		p.Meters = append(p.Meters, string(aiusage.InputTokens))
	}
	return p
}

func timestamp(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t.UTC(), Valid: true}
}

func wrap(what string, err error) error {
	if err != nil {
		return fmt.Errorf("ai cost: %s: %w", what, err)
	}
	return nil
}
