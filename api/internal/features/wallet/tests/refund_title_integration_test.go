//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// The slot-funding description carries the posting title, so a title with "refund" in it must not turn the
// Recruiter's spend into a refund. Only the sender decides: a refund comes from the system.
func TestPostingTitleWithRefundStaysASpend(t *testing.T) {
	e := newTopUpEnv(t)
	user := e.newUser(t)
	require.NoError(t, ledger.Credit(e.ctx, e.pool, user, 9, "Returned unused interview slots"))
	require.NoError(t, ledger.Debit(e.ctx, e.pool, user, 4, "Interview capacity: Payments & Refund Engineer, 4 slots"))
	var spendID uuid.UUID
	require.NoError(t, e.pool.QueryRow(e.ctx, `SELECT id FROM public.transactions WHERE "from" = $1`, user.String()).Scan(&spendID))

	page := func(txType string) domain.AdminTransactionPage {
		got, err := e.svc.ListBillingTransactions(e.ctx, domain.AdminTransactionFilter{Type: txType})
		require.NoError(t, err)
		return got
	}
	spends, refunds := page("spend"), page("refund")
	require.EqualValues(t, 1, spends.Total)
	require.Equal(t, spendID, spends.Items[0].ID)
	require.EqualValues(t, -4, spends.Items[0].CoinAmount)
	require.EqualValues(t, 1, refunds.Total, "the credit from the system is the only refund, whatever its text")
	require.EqualValues(t, 9, refunds.Items[0].CoinAmount)

	// A page past the end reads its total from the separate count query.
	past, err := e.svc.ListBillingTransactions(e.ctx, domain.AdminTransactionFilter{Type: "spend", Page: 2})
	require.NoError(t, err)
	require.EqualValues(t, 1, past.Total)

	item, err := e.svc.GetBillingTransaction(e.ctx, spendID)
	require.NoError(t, err)
	require.Equal(t, "spend", item.Type)
	require.EqualValues(t, -4, item.CoinAmount)

	summary, err := e.svc.GetBillingSummary(e.ctx, domain.AdminTransactionFilter{})
	require.NoError(t, err)
	require.EqualValues(t, 4, summary.CoinsSpent)
	require.EqualValues(t, 9, summary.CoinsRefunded)
	require.Len(t, summary.FeatureBreakdown, 1, "the feature breakdown lists spends")
}
