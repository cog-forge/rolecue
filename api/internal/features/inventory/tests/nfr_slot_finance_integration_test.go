//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/cog-forge/rolecue/api/internal/testsupport/finance"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/stretchr/testify/require"
)

func TestNFR5_StorageSlotPurchase(t *testing.T) {
	ctx, pool := finance.Open(t)
	s := newSeed(t, ctx, pool)
	svc := newService(pool)
	buyer := s.candidate(nil)
	finance.Fund(t, ctx, pool, buyer.ID, 10)
	for i, err := range finance.Storm(func(int) error {
		_, err := svc.PurchaseSlot(ctx, buyer, 3, "nfr-storage-slots")
		return err
	}) {
		require.NoError(t, err, "slot request %d", i+1)
	}
	balance, found := s.wallet(buyer.ID)
	require.True(t, found)
	require.EqualValues(t, 7, balance)
	require.EqualValues(t, domain.InitialCapacity+3, s.slots(buyer.ID))
	require.Len(t, s.ledgerRows(buyer.ID), 2, "opening credit and one debit")
	finance.AssertReconciled(t, ctx, pool)

	poor := s.candidate(nil)
	finance.Fund(t, ctx, pool, poor.ID, 2)
	for i, err := range finance.Storm(func(int) error {
		_, err := svc.PurchaseSlot(ctx, poor, 3, "nfr-storage-slots")
		return err
	}) {
		require.True(t, apperror.IsCode(err, apperror.CodeInsufficientBalance), "slot request %d returned %v", i+1, err)
	}
	balance, found = s.wallet(poor.ID)
	require.True(t, found)
	require.EqualValues(t, 2, balance)
	require.EqualValues(t, -1, s.slots(poor.ID), "no inventory row")
	require.Len(t, s.ledgerRows(poor.ID), 1, "opening credit only")
	wallets := finance.AssertReconciled(t, ctx, pool)
	t.Logf("N-5: %d storage-slot purchase requests, 1 charge, %d funding refusals, %d wallets reconciled at difference 0", finance.Requests, finance.Requests, wallets)
}
