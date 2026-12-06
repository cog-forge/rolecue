//go:build integration

// Package tests: the interview slot price is an Admin business setting. A posting keeps the price it was
// funded at, so a price change in between can never mint or burn coins at the terminal refund.
package tests

import (
	"context"
	"sync/atomic"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/application/repository"
	"github.com/cog-forge/rolecue/api/internal/features/application/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// livePrice is a settings source whose interview slot price a test can change while the service runs.
type livePrice struct{ price atomic.Int32 }

func (l *livePrice) Current(context.Context) bizsettings.Values {
	return bizsettings.Values{InterviewSlotPriceCoins: l.price.Load()}
}

func newPricedService(t *testing.T, pool *pgxpool.Pool, source bizsettings.Source) *service.Service {
	t.Helper()
	repo := repository.NewRepository(pool)
	repo.SetPriceSource(source)
	svc, err := service.New(repo, &stubCVLinker{})
	if err != nil {
		t.Fatal(err)
	}
	return svc
}

func (s *seed) storedSlotPrice(postingID uuid.UUID) *int32 {
	s.t.Helper()
	var price *int32
	if err := s.pool.QueryRow(s.ctx, `SELECT interview_slot_price FROM public.job_postings WHERE id = $1`, postingID).Scan(&price); err != nil {
		s.t.Fatal(err)
	}
	return price
}

func TestFundingChargesTheCurrentPriceAndStoresIt(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(3)
	svc := newPricedService(t, pool, live)
	owner := s.user("recruiter")
	s.wallet(owner, 100)
	postingID := s.posting(owner, "open", nil)

	got, err := svc.FundCapacity(ctx, owner, "recruiter", postingID, 5)
	if err != nil {
		t.Fatal(err)
	}
	if got.PricePerSlot != 3 {
		t.Fatalf("PricePerSlot = %d, want 3", got.PricePerSlot)
	}
	if b := s.balance(owner); b != 85 {
		t.Fatalf("balance = %d, want 100 - 5*3 = 85", b)
	}
	if p := s.storedSlotPrice(postingID); p == nil || *p != 3 {
		t.Fatalf("stored price = %v, want 3", p)
	}
}

func TestAnUnfundedPostingShowsWhatFundingCostsNow(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(2)
	svc := newPricedService(t, pool, live)
	owner := s.user("recruiter")
	postingID := s.posting(owner, "open", nil)

	got, err := svc.GetCapacity(ctx, owner, "recruiter", postingID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Funded || got.PricePerSlot != 2 {
		t.Fatalf("GetCapacity() = %+v, want unfunded at the current price 2", got)
	}
	live.price.Store(4)
	if got, _ = svc.GetCapacity(ctx, owner, "recruiter", postingID); got.PricePerSlot != 4 {
		t.Fatalf("PricePerSlot = %d, want the new price 4", got.PricePerSlot)
	}
}

// The core money rule: fund at 3, the Admin changes the price to 7, the posting closes. The refund is at 3.
func TestRefundCreditsThePriceTheSlotsWereFundedAtNotTheCurrentOne(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(3)
	svc := newPricedService(t, pool, live)
	owner := s.user("recruiter")
	s.wallet(owner, 100)
	postingID := s.posting(owner, "open", nil)
	if _, err := svc.FundCapacity(ctx, owner, "recruiter", postingID, 5); err != nil {
		t.Fatal(err)
	}
	if b := s.balance(owner); b != 85 {
		t.Fatalf("balance after funding = %d, want 85", b)
	}

	live.price.Store(7) // the Admin raises the price before the posting closes
	if _, err := svc.CloseIntake(ctx, owner, "recruiter", postingID); err != nil {
		t.Fatal(err)
	}
	if b := s.balance(owner); b != 100 {
		t.Fatalf("balance after the refund = %d, want 100 (5 slots refunded at the funded price 3, not 7)", b)
	}
	got, err := svc.GetCapacity(ctx, owner, "recruiter", postingID)
	if err != nil {
		t.Fatal(err)
	}
	if got.PricePerSlot != 3 || got.Refunded == nil || *got.Refunded != 15 {
		t.Fatalf("GetCapacity() = %+v, want price 3 and refunded 15", got)
	}
	if net := s.ledgerNet(owner); net != 0 {
		t.Fatalf("ledger net = %d, want 0: nothing was minted or burned", net)
	}
}

func TestAReplayOfTheSameFundingKeepsTheOriginalPrice(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(3)
	svc := newPricedService(t, pool, live)
	owner := s.user("recruiter")
	s.wallet(owner, 100)
	postingID := s.posting(owner, "open", nil)
	if _, err := svc.FundCapacity(ctx, owner, "recruiter", postingID, 4); err != nil {
		t.Fatal(err)
	}
	live.price.Store(9)
	got, err := svc.FundCapacity(ctx, owner, "recruiter", postingID, 4)
	if err != nil {
		t.Fatal(err)
	}
	if got.PricePerSlot != 3 {
		t.Fatalf("replay PricePerSlot = %d, want the funded price 3", got.PricePerSlot)
	}
	if b := s.balance(owner); b != 88 {
		t.Fatalf("balance = %d, want 88: the replay charged nothing", b)
	}
}

// A posting funded before prices were configurable has no stored price; it was funded at 1 coin.
func TestALegacyFundedPostingRefundsAtOneCoinWhateverTheCurrentPrice(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	live := &livePrice{}
	live.price.Store(8)
	svc := newPricedService(t, pool, live)
	owner := s.user("recruiter")
	s.wallet(owner, 100)
	postingID := s.posting(owner, "open", slot(6)) // funded directly: interview_slot set, price NULL
	if p := s.storedSlotPrice(postingID); p != nil {
		t.Fatalf("a legacy posting must have no stored price, got %d", *p)
	}
	got, err := svc.GetCapacity(ctx, owner, "recruiter", postingID)
	if err != nil {
		t.Fatal(err)
	}
	if got.PricePerSlot != 1 {
		t.Fatalf("legacy PricePerSlot = %d, want 1", got.PricePerSlot)
	}
	s.application(postingID, s.user("candidate"))
	if _, err := svc.CloseIntake(ctx, owner, "recruiter", postingID); err != nil {
		t.Fatal(err)
	}
	if b := s.balance(owner); b != 106 {
		t.Fatalf("balance = %d, want 100 + 6 slots * 1 coin = 106", b)
	}
}
