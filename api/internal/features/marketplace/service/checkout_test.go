package service_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/marketplace/domain"
	"github.com/cog-forge/rolecue/api/internal/features/marketplace/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
)

// checkoutRepo embeds the interface so only Checkout needs a fake; any other call panics on nil.
type checkoutRepo struct {
	service.Repository
	calls  int
	errors []error
	keys   []string
}

func (r *checkoutRepo) Checkout(_ context.Context, req domain.PurchaseRequest) (domain.PurchaseResult, error) {
	r.calls++
	r.keys = append(r.keys, req.KeyText)
	if r.calls <= len(r.errors) && r.errors[r.calls-1] != nil {
		return domain.PurchaseResult{}, r.errors[r.calls-1]
	}
	return domain.PurchaseResult{Balance: 30}, nil
}

func pgFailure(code string) error {
	return apperror.Wrap(apperror.CodeInternal, "unable to save", &pgconn.PgError{Code: code})
}

func purchase(t *testing.T, repo *checkoutRepo) (domain.PurchaseResult, error) {
	t.Helper()
	listing := uuid.New()
	key, err := ledger.NewMarketplaceKey(listing, 20, "q7Zt3KfA9xLmP2Vd")
	if err != nil {
		t.Fatal(err)
	}
	// Purchase never signs a URL, so the preview signer is not needed here.
	return service.New(repo, nil).Purchase(context.Background(), uuid.New(), listing, 20, key)
}

func TestPurchaseRetriesWholeTransactionOnDeadlock(t *testing.T) {
	for _, code := range []string{"40P01", "40001"} {
		repo := &checkoutRepo{errors: []error{pgFailure(code), pgFailure(code)}}
		res, err := purchase(t, repo)
		if err != nil || res.Balance != 30 || repo.calls != 3 {
			t.Fatalf("%s: err=%v calls=%d", code, err, repo.calls)
		}
		if repo.keys[0] != repo.keys[1] || repo.keys[1] != repo.keys[2] {
			t.Errorf("every attempt must use the same key: %v", repo.keys)
		}
	}
}

func TestPurchaseGivesUpAfterThreeAttempts(t *testing.T) {
	repo := &checkoutRepo{errors: []error{pgFailure("40P01"), pgFailure("40P01"), pgFailure("40P01"), pgFailure("40P01")}}
	_, err := purchase(t, repo)
	if !ledger.IsRetryable(err) || repo.calls != domain.MaxCheckoutAttempts {
		t.Fatalf("err=%v calls=%d", err, repo.calls)
	}
}

func TestPurchaseDoesNotRetryOtherErrors(t *testing.T) {
	refusal := apperror.New(apperror.CodeInsufficientBalance, "no coins")
	repo := &checkoutRepo{errors: []error{refusal}}
	if _, err := purchase(t, repo); !errors.Is(err, refusal) || repo.calls != 1 {
		t.Fatalf("err=%v calls=%d", err, repo.calls)
	}
}

func TestPurchaseRejectsBadRequestBeforeStorage(t *testing.T) {
	repo := &checkoutRepo{}
	svc := service.New(repo, nil)
	listing := uuid.New()
	for name, key := range map[string]string{"empty": "", "slot key": "slot-purchase-0001"} {
		if _, err := svc.Purchase(context.Background(), uuid.New(), listing, 20, key); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
	if repo.calls != 0 {
		t.Errorf("storage reached %d times", repo.calls)
	}
}

type fixedSettings struct{ min, max int32 }

func (f fixedSettings) Current(context.Context) bizsettings.Values {
	return bizsettings.Values{MarketplaceMinPriceCoins: f.min, MarketplaceMaxPriceCoins: f.max}
}

// A listing priced outside the configured range cannot be created or edited, and is refused before the
// repository is reached (the embedded interface is nil, so any repository call would panic).
func TestCreateAndEditRefuseAPriceOutsideTheConfiguredRange(t *testing.T) {
	svc := service.New(nil, nil)
	svc.SetSettingsSource(fixedSettings{min: 10, max: 50})
	p := domain.Payload{Title: "Alex", DefaultPersonality: "Calm, asks one question at a time", PriceCoins: 5}
	if _, err := svc.Create(context.Background(), uuid.New(), uuid.New(), p); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("Create below the minimum: %v", err)
	}
	p.PriceCoins = 51
	if _, err := svc.Edit(context.Background(), uuid.New(), uuid.New(), time.Now(), p); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("Edit above the maximum: %v", err)
	}
}

// The purchase is checked against the hard limits only: a listing created under an older range stays buyable
// after an Admin narrows the range.
func TestPurchaseIgnoresTheConfiguredRange(t *testing.T) {
	repo := &checkoutRepo{}
	svc := service.New(repo, nil)
	svc.SetSettingsSource(fixedSettings{min: 100, max: 200})
	listing := uuid.New()
	key, err := ledger.NewMarketplaceKey(listing, 5, "q7Zt3KfA9xLmP2Vd")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Purchase(context.Background(), uuid.New(), listing, 5, key); err != nil {
		t.Fatalf("a listing priced 5 must stay buyable under a 100..200 range: %v", err)
	}
	if repo.calls != 1 {
		t.Fatalf("checkout calls = %d, want 1", repo.calls)
	}
}
