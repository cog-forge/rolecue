//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/testsupport/finance"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestNFR5_PracticeStart(t *testing.T) {
	ctx, pool := finance.Open(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool, 3)
	candidate := s.user("candidate")
	finance.Fund(t, ctx, pool, candidate, 20)
	profile, _ := s.confirmedProfile(candidate, 3)
	input := practiceInput(profile)
	input.IdempotencyKey = "nfr-practice"
	ids := make([]uuid.UUID, finance.Requests)
	created := make([]bool, finance.Requests)
	for i, err := range finance.Storm(func(i int) error {
		result, fresh, err := svc.Create(ctx, candidate, "candidate", input)
		ids[i], created[i] = result.ID, fresh
		return err
	}) {
		require.NoError(t, err, "practice request %d", i+1)
		require.NotEqual(t, uuid.Nil, ids[i])
		require.Equal(t, ids[0], ids[i])
	}
	fresh := 0
	for _, made := range created {
		if made {
			fresh++
		}
	}
	require.Equal(t, 1, fresh)
	require.Equal(t, 1, s.interviewRows(profile))
	require.Equal(t, 3, s.questionRows(profile))
	require.EqualValues(t, 15, s.balance(candidate))
	require.Len(t, s.coinRows(candidate), 2, "opening credit and one debit")
	finance.AssertReconciled(t, ctx, pool)

	poor := s.user("candidate")
	finance.Fund(t, ctx, pool, poor, 4)
	poorProfile, _ := s.confirmedProfile(poor, 3)
	input = practiceInput(poorProfile)
	input.IdempotencyKey = "nfr-practice"
	for _, err := range finance.Storm(func(int) error {
		_, _, err := svc.Create(ctx, poor, "candidate", input)
		return err
	}) {
		assertCode(t, err, apperror.CodeInsufficientBalance)
	}
	require.Zero(t, s.interviewRows(poorProfile))
	require.Zero(t, s.questionRows(poorProfile))
	require.EqualValues(t, 4, s.balance(poor))
	require.Len(t, s.coinRows(poor), 1, "opening credit only")
	wallets := finance.AssertReconciled(t, ctx, pool)
	t.Logf("N-5: %d practice-start requests, 1 charge, %d funding refusals, %d wallets reconciled at difference 0", finance.Requests, finance.Requests, wallets)
}
