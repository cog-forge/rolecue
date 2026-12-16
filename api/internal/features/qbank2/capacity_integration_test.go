//go:build integration

package qbank2_test

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func fundWallet(t *testing.T, ctx context.Context, pool *pgxpool.Pool, owner uuid.UUID, coins int32) {
	t.Helper()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := ledger.Credit(ctx, tx, owner, coins, "test funding"); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	// Runs before the user is deleted (cleanups run last-in first), so the wallet foreign key does not block it.
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM public.transactions WHERE "from" = $1 OR "to" = $1`, owner.String())
		_, _ = pool.Exec(context.Background(), `DELETE FROM public.wallets WHERE user_id = $1`, owner)
	})
}

func balanceOf(t *testing.T, ctx context.Context, pool *pgxpool.Pool, owner uuid.UUID) int32 {
	t.Helper()
	var b int32
	if err := pool.QueryRow(ctx, `SELECT balance FROM public.wallets WHERE user_id = $1`, owner).Scan(&b); err != nil {
		t.Fatal(err)
	}
	return b
}

// QB2-C01: 1 coin buys 100 more active questions, for good, charged once per idempotency key.
func TestPurchaseCapacityChargesOneCoinPerHundredQuestions(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	fundWallet(t, ctx, pool, owner, 5)

	before, _, err := svc.Ents.Int(ctx, owner, qbank2.KeyMaxActive)
	if err != nil {
		t.Fatal(err)
	}
	got, err := svc.PurchaseCapacity(ctx, owner, "recruiter", 2, "test-key-0001")
	if err != nil {
		t.Fatal(err)
	}
	if got.Questions != 200 || got.Coins != 2 || got.Limit != before+200 || got.PurchasedTotal != 200 || got.Replayed {
		t.Fatalf("purchase = %+v, want 2 coins -> 200 questions on top of %d", got, before)
	}
	if b := balanceOf(t, ctx, pool, owner); b != 3 {
		t.Fatalf("balance = %d, want 3 after paying 2 of 5 coins", b)
	}

	// The SQL callers (save to bank, restore) read the same limit.
	var sqlLimit int
	if err := pool.QueryRow(ctx, `SELECT public.resolve_entitlement_int($1,'qbank.max_active_questions',100)`, owner).Scan(&sqlLimit); err != nil {
		t.Fatal(err)
	}
	if int64(sqlLimit) != before+200 {
		t.Fatalf("SQL limit = %d, want %d", sqlLimit, before+200)
	}

	// The same key again is the same purchase: nothing more is charged or added.
	again, err := svc.PurchaseCapacity(ctx, owner, "recruiter", 2, "test-key-0001")
	if err != nil {
		t.Fatal(err)
	}
	if !again.Replayed || again.ID != got.ID || again.PurchasedTotal != 200 {
		t.Fatalf("replay = %+v, want the first purchase back", again)
	}
	if b := balanceOf(t, ctx, pool, owner); b != 3 {
		t.Fatalf("balance after replay = %d, want 3", b)
	}

	// Reusing the same key with a different coin amount is refused rather than silently replaying.
	if _, err := svc.PurchaseCapacity(ctx, owner, "recruiter", 1, "test-key-0001"); err == nil {
		t.Fatal("reusing idempotency key with a different coin amount must be rejected")
	}

	// A second purchase with a new key adds on top.
	second, err := svc.PurchaseCapacity(ctx, owner, "recruiter", 1, "test-key-0002")
	if err != nil {
		t.Fatal(err)
	}
	if second.PurchasedTotal != 300 || second.Limit != before+300 || balanceOf(t, ctx, pool, owner) != 2 {
		t.Fatalf("second = %+v", second)
	}
}

// QB2-C02: a balance that is too low buys nothing and leaves no purchase row; bad input is refused first.
func TestPurchaseCapacityRefusals(t *testing.T) {
	ctx, pool, svc, _ := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	fundWallet(t, ctx, pool, owner, 1)

	_, err := svc.PurchaseCapacity(ctx, owner, "recruiter", 2, "test-key-0003")
	var app *apperror.AppError
	if !errors.As(err, &app) || app.Code != apperror.CodeInsufficientBalance {
		t.Fatalf("err = %v, want INSUFFICIENT_BALANCE", err)
	}
	var rows int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM public.bank_capacity_purchases WHERE owner_id = $1`, owner).Scan(&rows)
	if rows != 0 || balanceOf(t, ctx, pool, owner) != 1 {
		t.Fatalf("a refused purchase left %d rows, balance %d", rows, balanceOf(t, ctx, pool, owner))
	}
	for name, tc := range map[string]struct {
		coins int
		key   string
		role  string
	}{
		"zero coins":  {0, "test-key-0004", "recruiter"},
		"too many":    {qbank2.MaxCoinsPerPurchase + 1, "test-key-0005", "recruiter"},
		"short key":   {1, "k", "recruiter"},
		"not a buyer": {1, "test-key-0006", "candidate"},
	} {
		if _, err := svc.PurchaseCapacity(ctx, owner, tc.role, tc.coins, tc.key); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
}
