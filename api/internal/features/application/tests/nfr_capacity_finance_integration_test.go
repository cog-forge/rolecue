//go:build integration

package tests

import (
	"fmt"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/application/repository"
	"github.com/cog-forge/rolecue/api/internal/testsupport/finance"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/stretchr/testify/require"
)

func TestNFR5_CapacityFunding(t *testing.T) {
	ctx, pool := finance.Open(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool)
	owner := s.user("recruiter")
	finance.Fund(t, ctx, pool, owner, 100)
	posting := s.posting(owner, "open", nil)
	for i, err := range finance.Storm(func(int) error {
		_, err := svc.FundCapacity(ctx, owner, "recruiter", posting, 5)
		return err
	}) {
		require.NoError(t, err, "funding request %d", i+1)
	}
	status, slots := s.postingState(posting)
	require.Equal(t, "open", status)
	require.NotNil(t, slots)
	require.EqualValues(t, 5, *slots)
	require.EqualValues(t, 95, s.balance(owner))
	rows := s.postingRows(posting)
	require.Len(t, rows, 1)
	require.True(t, hasRow(rows, owner.String(), "system", 5))
	finance.AssertReconciled(t, ctx, pool)

	poor := s.user("recruiter")
	finance.Fund(t, ctx, pool, poor, 4)
	unfunded := s.posting(poor, "open", nil)
	for _, err := range finance.Storm(func(int) error {
		_, err := svc.FundCapacity(ctx, poor, "recruiter", unfunded, 5)
		return err
	}) {
		assertCode(t, err, apperror.CodeInsufficientBalance)
	}
	status, slots = s.postingState(unfunded)
	require.Equal(t, "open", status)
	require.Nil(t, slots)
	require.Empty(t, s.postingRows(unfunded))
	require.EqualValues(t, 4, s.balance(poor))
	wallets := finance.AssertReconciled(t, ctx, pool)
	t.Logf("N-5: %d capacity funding requests, 1 charge, %d funding refusals, %d wallets reconciled at difference 0", finance.Requests, finance.Requests, wallets)
}

func TestNFR5_UnusedCapacityRefund(t *testing.T) {
	ctx, pool := finance.Open(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool)
	owner := s.user("recruiter")
	finance.Fund(t, ctx, pool, owner, 100)
	posting := s.posting(owner, "open", nil)
	_, err := svc.FundCapacity(ctx, owner, "recruiter", posting, 5)
	require.NoError(t, err)
	app := s.application(posting, s.user("candidate"))
	approve(t, ctx, svc, owner, posting, app)
	_, err = svc.CloseIntake(ctx, owner, "recruiter", posting)
	require.NoError(t, err)
	// One interview consumed a slot before the application reached its final state.
	s.interview(app)
	s.setApplicationStatus(app, "approved")
	require.EqualValues(t, 95, s.balance(owner))
	finance.AssertReconciled(t, ctx, pool)

	repo := repository.NewRepository(pool)
	for i, err := range finance.Storm(func(int) error {
		status, err := repo.EvaluateTerminalClose(ctx, posting)
		if err == nil && status != "closed" {
			return fmt.Errorf("terminal status is %q, want closed", status)
		}
		return err
	}) {
		require.NoError(t, err, "close request %d", i+1)
	}
	require.EqualValues(t, 99, s.balance(owner))
	rows := s.postingRows(posting)
	require.Len(t, rows, 2)
	require.True(t, hasRow(rows, owner.String(), "system", 5))
	require.True(t, hasRow(rows, "system", owner.String(), 4))
	wallets := finance.AssertReconciled(t, ctx, pool)
	t.Logf("N-5: %d terminal close requests, 1 refund of 4 unused slots, %d wallets reconciled at difference 0", finance.Requests, wallets)
}
