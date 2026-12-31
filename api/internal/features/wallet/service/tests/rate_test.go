package tests

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type fixedRate struct {
	rate float64
	err  error
}

func (r fixedRate) VNDPerUSD(context.Context) (float64, error) { return r.rate, r.err }

// checkoutService converts at 25,000 VND per dollar, so a 200 cent package costs 50,000 VND.
func checkoutService(repo service.WalletRepository, gateway service.PayOSClient) *service.Service {
	svc := service.NewService(repo, gateway)
	svc.SetRates(fixedRate{rate: 25_000})
	return svc
}

func TestCreateDepositCheckoutNeedsAnExchangeRate(t *testing.T) {
	repo, gateway := new(MockRepo), new(MockPayOS)
	packageID := uuid.New()
	repo.On("GetCoinPackageByID", mock.Anything, packageID).Return(domain.CoinPackage{
		ID: packageID, Name: "Starter", PriceUSDCents: 74, CoinAmount: 20, IsActive: true,
	}, nil)
	svc := service.NewService(repo, gateway)
	svc.SetRates(fixedRate{err: errors.New("feed down")})

	_, err := svc.CreateDepositCheckout(context.Background(), uuid.New(), packageID, "", "")

	require.Error(t, err)
	repo.AssertNotCalled(t, "InsertTransaction", mock.Anything, mock.Anything, mock.Anything)
	gateway.AssertNotCalled(t, "CreatePaymentLink", mock.Anything, mock.Anything)
}
