//go:build integration

package tests

import (
	"context"
	"sync/atomic"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/repository"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/jackc/pgx/v5/pgxpool"
)

type livePrice struct{ price atomic.Int32 }

func (l *livePrice) Current(context.Context) bizsettings.Values {
	return bizsettings.Values{InventorySlotPriceCoins: l.price.Load()}
}

func newPricedService(pool *pgxpool.Pool, source bizsettings.Source) *service.Service {
	repo := repository.NewRepository(pool)
	repo.SetPriceSource(source)
	return service.NewService(repo, nil)
}

func TestSlotPurchaseChargesTheLivePricePerSlot(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(4)
	svc := newPricedService(pool, live)
	user := s.candidate(coins(20))

	got, err := svc.PurchaseSlot(ctx, user, 2, "")
	if err != nil {
		t.Fatal(err)
	}
	if got.Balance != 12 || got.Capacity.Capacity != domain.InitialCapacity+2 {
		t.Fatalf("PurchaseSlot() = %+v, want balance 20 - 2*4 = 12", got)
	}
	if rows := s.ledgerRows(user.ID); len(rows) != 1 || rows[0].amount != 8 {
		t.Fatalf("ledger rows = %+v, want one debit of 8", rows)
	}

	live.price.Store(1) // an Admin lowers the price: the next purchase follows at once
	got, err = svc.PurchaseSlot(ctx, user, 3, "")
	if err != nil || got.Balance != 9 {
		t.Fatalf("second purchase = %+v, %v, want balance 12 - 3 = 9", got, err)
	}
}

func TestSlotPurchaseRefusesWhenTheLivePriceExceedsTheBalance(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(10)
	svc := newPricedService(pool, live)
	user := s.candidate(coins(25))
	if _, err := svc.PurchaseSlot(ctx, user, 3, ""); !apperror.IsCode(err, apperror.CodeInsufficientBalance) {
		t.Fatalf("err = %v, want INSUFFICIENT_BALANCE (3 slots at 10 cost 30 of 25)", err)
	}
	if balance, _ := s.wallet(user.ID); balance != 25 {
		t.Fatalf("balance = %d, a refused purchase must charge nothing", balance)
	}
}

// A retry of the same keyed purchase under an unchanged price charges once.
func TestKeyedPurchaseAtALivePriceChargesOnce(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(3)
	svc := newPricedService(pool, live)
	user := s.candidate(coins(30))
	if _, err := svc.PurchaseSlot(ctx, user, 2, "retry-key"); err != nil {
		t.Fatal(err)
	}
	again, err := svc.PurchaseSlot(ctx, user, 2, "retry-key")
	if err != nil || again.Balance != 24 {
		t.Fatalf("replay = %+v, %v, want balance 30 - 6 = 24 (charged once)", again, err)
	}
}

// If the price changes between the first attempt and its retry, the replay is refused instead of charged
// again: it is a validation error and never a double charge.
func TestKeyedReplayAfterAPriceChangeNeverChargesTwice(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(3)
	svc := newPricedService(pool, live)
	user := s.candidate(coins(30))
	if _, err := svc.PurchaseSlot(ctx, user, 2, "price-moves"); err != nil {
		t.Fatal(err)
	}
	live.price.Store(5)
	if _, err := svc.PurchaseSlot(ctx, user, 2, "price-moves"); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("err = %v, want VALIDATION_ERROR", err)
	}
	if balance, _ := s.wallet(user.ID); balance != 24 {
		t.Fatalf("balance = %d, want 24: charged once at the original price", balance)
	}
}
