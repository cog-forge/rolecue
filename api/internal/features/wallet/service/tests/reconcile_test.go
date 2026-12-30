package tests

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/repository"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestReconcilePendingSettlesPaidOrdersAndOneFailureDoesNotStopTheRest(t *testing.T) {
	ctx, _ := observedContext()
	repo, gateway := new(MockRepo), new(MockPayOS)
	now := time.Date(2026, 12, 16, 10, 0, 0, 0, time.UTC)
	const unknown, waiting, paid = int64(100000000001), int64(100000000002), int64(100000000003)
	userID, txID := uuid.New(), uuid.New()

	// Only orders older than three minutes are asked about.
	repo.On("ListPendingDeposits", mock.Anything, now.Add(-3*time.Minute), int32(50)).Return([]int64{unknown, waiting, paid}, nil)
	for _, code := range []int64{unknown, waiting, paid} {
		repo.On("MarkDepositChecked", mock.Anything, code, now).Return(nil).Once()
	}
	gateway.On("GetPaymentLink", mock.Anything, unknown).Return((*payos.PaymentLink)(nil), errors.New("order not found"))
	gateway.On("GetPaymentLink", mock.Anything, waiting).Return(&payos.PaymentLink{OrderCode: waiting, Status: payos.PaymentLinkStatusPending}, nil)
	gateway.On("GetPaymentLink", mock.Anything, paid).Return(&payos.PaymentLink{
		OrderCode: paid, Amount: 50000, AmountPaid: 50000, Status: payos.PaymentLinkStatusPaid,
	}, nil)
	for _, code := range []int64{waiting, paid} {
		repo.On("GetTransactionByPayOSOrderCodeForUpdate", mock.Anything, (*repository.Queries)(nil), code).Return(domain.Transaction{
			ID: txID, To: &userID, Amount: 100, Status: domain.StatusPending,
		}, nil)
	}
	repo.On("UpdateTransactionStatus", mock.Anything, (*repository.Queries)(nil), txID, domain.StatusSuccess).
		Return(domain.Transaction{ID: txID, To: &userID, Amount: 100, Status: domain.StatusSuccess}, nil).Once()
	repo.On("CreditPaidOrder", mock.Anything, (*repository.Queries)(nil), userID, int32(100)).Return(nil).Once()

	settled, err := service.NewService(repo, gateway).ReconcilePending(ctx, now)

	require.NoError(t, err)
	assert.Equal(t, 1, settled)
	repo.AssertExpectations(t)
}

func TestReconcilePendingStopsWhenTheRunIsCancelled(t *testing.T) {
	repo, gateway := new(MockRepo), new(MockPayOS)
	repo.On("ListPendingDeposits", mock.Anything, mock.Anything, mock.Anything).Return([]int64{100000000001}, nil)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	_, err := service.NewService(repo, gateway).ReconcilePending(ctx, time.Now())

	assert.ErrorIs(t, err, context.Canceled)
	gateway.AssertNotCalled(t, "GetPaymentLink", mock.Anything, mock.Anything)
}

func TestCreateDepositCheckoutStoresTheExpectedPrice(t *testing.T) {
	repo, gateway := new(MockRepo), new(MockPayOS)
	packageID := uuid.New()
	repo.On("GetCoinPackageByID", mock.Anything, packageID).Return(domain.CoinPackage{
		ID: packageID, Name: "Starter", PriceUSDCents: 200, CoinAmount: 100, IsActive: true,
	}, nil)
	repo.On("InsertTransaction", mock.Anything, (*repository.Queries)(nil), mock.MatchedBy(func(tx domain.Transaction) bool {
		return tx.ExpectedVND != nil && *tx.ExpectedVND == 50000 && *tx.PriceUSDCents == 200 && tx.Amount == 100
	})).Return(domain.Transaction{ID: uuid.New()}, nil).Once()
	gateway.On("CreatePaymentLink", mock.Anything, mock.Anything).Return(payos.CreateLinkResponse{CheckoutURL: "https://pay.test"}, nil)

	_, err := checkoutService(repo, gateway).CreateDepositCheckout(context.Background(), uuid.New(), packageID, "", "")

	require.NoError(t, err)
	repo.AssertExpectations(t)
}

func TestOutstandingValueLeavesOutCoinsAnAdminGranted(t *testing.T) {
	req := domain.RevenueReportRequest{From: vnDay(2026, 10, 1), To: vnDay(2026, 10, 28), Compare: domain.CompareSamePeriodLastYear}
	current := domain.RevenuePeriodData{Summary: domain.BillingSummary{CoinsAdjusted: 200, CoinsTraded: 30}}

	report := service.BuildRevenueReport(req, current, domain.RevenuePeriodData{},
		domain.CoinTotals{Outstanding: 300, RevenueUSDCents: 100000, CoinsSold: 100, CoinsAdjusted: 200})

	assert.Equal(t, int64(300), report.OutstandingCoins)
	assert.Equal(t, int64(100000), report.OutstandingValueUSDCents, "200 of the 300 coins were free")
	assert.Equal(t, int64(200), report.Current.CoinsAdjusted)
	assert.Equal(t, int64(30), report.Current.CoinsTraded)
}

func TestValidateAdminFilterAcceptsTradeType(t *testing.T) {
	filter := domain.AdminTransactionFilter{Type: "Trade"}
	require.NoError(t, service.ValidateAdminFilter(&filter, 100))
	assert.Equal(t, "trade", filter.Type)
}
