package repository

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type stubRow struct {
	val *int32
	err error
}

func (r stubRow) Scan(dest ...any) error {
	if r.err != nil {
		return r.err
	}
	if len(dest) == 1 {
		if target, ok := dest[0].(**int32); ok {
			*target = r.val
		}
	}
	return nil
}

type stubQuerier struct{ row pgx.Row }

func (q stubQuerier) QueryRow(context.Context, string, ...any) pgx.Row { return q.row }

func TestPostingSlotPricePropagatesQueryErrors(t *testing.T) {
	repo := &Repository{}
	recruiterID := uuid.New()

	t.Run("no rows falls back to default", func(t *testing.T) {
		price, err := repo.postingSlotPrice(context.Background(), stubQuerier{stubRow{err: pgx.ErrNoRows}}, recruiterID, nil, nil)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if price != domain.PricePerInterviewSlot {
			t.Fatalf("price = %d, want %d", price, domain.PricePerInterviewSlot)
		}
	})

	t.Run("override value is honored", func(t *testing.T) {
		override := int32(7)
		price, err := repo.postingSlotPrice(context.Background(), stubQuerier{stubRow{val: &override}}, recruiterID, nil, nil)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if price != 7 {
			t.Fatalf("price = %d, want 7", price)
		}
	})

	t.Run("database error is returned instead of swallowed", func(t *testing.T) {
		_, err := repo.postingSlotPrice(context.Background(), stubQuerier{stubRow{err: errors.New("connection reset")}}, recruiterID, nil, nil)
		if err == nil {
			t.Fatal("expected non-ErrNoRows error to be returned")
		}
	})
}
