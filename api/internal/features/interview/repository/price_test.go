package repository

import (
	"context"
	"errors"
	"testing"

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

func TestResolvePracticeCoinsPropagatesQueryErrors(t *testing.T) {
	candidateID := uuid.New()

	t.Run("no rows falls back to default", func(t *testing.T) {
		coins, err := resolvePracticeCoins(context.Background(), stubQuerier{stubRow{err: pgx.ErrNoRows}}, candidateID, 5)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if coins != 5 {
			t.Fatalf("coins = %d, want 5", coins)
		}
	})

	t.Run("override value is honored", func(t *testing.T) {
		override := int32(0)
		coins, err := resolvePracticeCoins(context.Background(), stubQuerier{stubRow{val: &override}}, candidateID, 5)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if coins != 0 {
			t.Fatalf("coins = %d, want 0", coins)
		}
	})

	t.Run("database error is returned instead of swallowed", func(t *testing.T) {
		_, err := resolvePracticeCoins(context.Background(), stubQuerier{stubRow{err: errors.New("tx aborted")}}, candidateID, 5)
		if err == nil {
			t.Fatal("expected non-ErrNoRows error to be returned")
		}
	})
}
