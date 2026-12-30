//go:build integration

package tests

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/repository"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// seedOctober (transaction_dates_integration_test.go) gives Alice (candidate) a paid top-up on 1 Oct
// and one before October, and Bob (recruiter) a paid top-up exactly at the end of October.
func TestRevenuePeriod_TopupsRolesAndNewPayers(t *testing.T) {
	ctx, tx := openIntegrationTx(t)
	aliceID, _ := seedOctober(ctx, t, tx)
	_, err := tx.Exec(ctx, `DELETE FROM public.wallets`)
	require.NoError(t, err)
	_, err = tx.Exec(ctx, `INSERT INTO public.wallets (user_id, balance) VALUES ($1, 70)`, aliceID)
	require.NoError(t, err)
	repo := repository.NewRepositoryWithDB(tx)

	october, err := repo.GetRevenuePeriod(ctx, octFrom, octTo)
	require.NoError(t, err)
	require.Equal(t, int64(50000), october.Summary.TotalRevenue)
	require.Len(t, october.Topups, 1)
	require.Equal(t, "candidate", october.Topups[0].UserRole)
	require.Equal(t, "Window Starter", october.Topups[0].PackageName)
	require.Equal(t, int64(50000), october.Topups[0].PaidUSDCents)
	require.Equal(t, octFrom, october.Topups[0].CreatedAt)
	require.Equal(t, int64(0), october.NewPayers, "Alice paid before October, so she returns")

	november, err := repo.GetRevenuePeriod(ctx, octTo, octTo.AddDate(0, 1, 0))
	require.NoError(t, err)
	require.Len(t, november.Topups, 1)
	require.Equal(t, "recruiter", november.Topups[0].UserRole)
	require.Equal(t, int64(1), november.NewPayers, "Bob's first paid top-up is at the start of November")

	totals, err := repo.GetCoinTotals(ctx)
	require.NoError(t, err)
	require.Equal(t, int64(70), totals.Outstanding)
	require.Equal(t, int64(250000), totals.RevenueUSDCents)
	require.Equal(t, int64(500), totals.CoinsSold)
}

// TestRevenueReport_ReconcilesTotalPackagesRolesAndSeriesInUSDCents guards against mixing expected_vnd
// with price_usd_cents across admin billing & revenue queries: total revenue must equal the sum by
// package, the sum by role, and the sum across the daily series, all in USD cents.
func TestRevenueReport_ReconcilesTotalPackagesRolesAndSeriesInUSDCents(t *testing.T) {
	ctx, tx := openIntegrationTx(t)
	_, err := tx.Exec(ctx, `DELETE FROM public.transactions`)
	require.NoError(t, err)

	candidateID, recruiterID := uuid.New(), uuid.New()
	_, err = tx.Exec(ctx, `
		INSERT INTO public.users (id, name, email, role, email_verified)
		VALUES ($1, 'Candidate Payer', 'cand.reconcile@example.com', 'candidate', true),
		       ($2, 'Recruiter Payer', 'rec.reconcile@example.com', 'recruiter', true)
	`, candidateID, recruiterID)
	require.NoError(t, err)

	type topupSeed struct {
		userID        uuid.UUID
		pkg           string
		coins         int32
		expectedVND   int64
		priceUSDCents int64
		orderCode     string
		createdAt     time.Time
	}
	seeds := []topupSeed{
		{candidateID, "Starter", 20, 194_000, 760, "920001", octFrom.Add(2 * time.Hour)},
		{candidateID, "Practice", 200, 1_896_000, 7417, "920002", octFrom.Add(26 * time.Hour)},
		{recruiterID, "Studio", 150, 1_266_000, 4950, "920003", octFrom.Add(50 * time.Hour)},
		{recruiterID, "Team", 100, 978_000, 3814, "920004", octFrom.Add(74 * time.Hour)},
	}

	var firstTxID uuid.UUID
	for i, s := range seeds {
		var id uuid.UUID
		err = tx.QueryRow(ctx, `
			INSERT INTO public.transactions ("from", "to", amount, currency, description, status, payos_order_code, created_at, expected_vnd, price_usd_cents)
			VALUES ('system', $1, $2, 'USD', $3, 'success', $4, $5, $6, $7)
			RETURNING id
		`, s.userID.String(), s.coins, "Deposit: "+s.pkg, s.orderCode, s.createdAt, s.expectedVND, s.priceUSDCents).Scan(&id)
		require.NoError(t, err)
		if i == 0 {
			firstTxID = id
		}
	}

	repo := repository.NewRepositoryWithDB(tx)
	current, err := repo.GetRevenuePeriod(ctx, octFrom, octTo)
	require.NoError(t, err)
	comparison, err := repo.GetRevenuePeriod(ctx, octFrom.AddDate(-1, 0, 0), octTo.AddDate(-1, 0, 0))
	require.NoError(t, err)
	totals, err := repo.GetCoinTotals(ctx)
	require.NoError(t, err)

	report := service.BuildRevenueReport(domain.RevenueReportRequest{
		From: octFrom, To: octTo, Compare: domain.CompareSamePeriodLastYear,
	}, current, comparison, totals)

	const wantTotal int64 = 760 + 7417 + 4950 + 3814 // $169.41 (not 4,334,000 VND)
	require.Equal(t, wantTotal, report.Current.RevenueUSDCents)
	require.Equal(t, wantTotal/4, report.Current.AverageOrderUSDCents)
	require.Equal(t, wantTotal, totals.RevenueUSDCents)

	var sumByPackage int64
	for _, item := range report.ByPackage {
		sumByPackage += item.RevenueUSDCents
	}
	require.Equal(t, report.Current.RevenueUSDCents, sumByPackage, "total revenue must equal sum by package")

	var sumByRole int64
	for _, item := range report.ByRole {
		sumByRole += item.RevenueUSDCents
	}
	require.Equal(t, report.Current.RevenueUSDCents, sumByRole, "total revenue must equal sum by role")

	var sumByDay int64
	for _, point := range report.Series {
		sumByDay += point.RevenueUSDCents
	}
	require.Equal(t, report.Current.RevenueUSDCents, sumByDay, "total revenue must equal sum across series")

	// Single-transaction detail must also return price_usd_cents, never expected_vnd.
	detail, err := repo.GetAdminTransactionByID(ctx, firstTxID)
	require.NoError(t, err)
	require.Equal(t, int64(760), detail.PaidUSDCents)

	// Whole-dollar amount_min filter ($40) must apply consistently across list, count, summary, and package breakdown.
	minDollars := int64(40)
	filtered := domain.AdminTransactionFilter{DateFrom: &octFrom, DateTo: &octTo, AmountMin: &minDollars, Page: 1, PageSize: 20}
	page, err := repo.ListAdminTransactions(ctx, filtered)
	require.NoError(t, err)
	require.Equal(t, int64(2), page.Total)

	pastPage, err := repo.ListAdminTransactions(ctx, domain.AdminTransactionFilter{DateFrom: &octFrom, DateTo: &octTo, AmountMin: &minDollars, Page: 2, PageSize: 20})
	require.NoError(t, err)
	require.Equal(t, int64(2), pastPage.Total, "CountAdminTransactions must filter on price_usd_cents")

	filteredSummary, err := repo.GetBillingSummary(ctx, filtered)
	require.NoError(t, err)
	require.Equal(t, int64(7417+4950), filteredSummary.TotalRevenue)
	var filteredPkgSum int64
	for _, pkg := range filteredSummary.PackageBreakdown {
		filteredPkgSum += pkg.RevenueUSDCents
	}
	require.Equal(t, filteredSummary.TotalRevenue, filteredPkgSum, "filtered package breakdown must match filtered summary")
}
