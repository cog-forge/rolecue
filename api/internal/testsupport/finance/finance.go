//go:build integration

// Package finance supports integration tests that reconcile every wallet in an isolated database.
package finance

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
)

const Requests = 100

// Open creates and migrates a disposable database in the cluster supplied by CI.
// Each flow needs its own database because other integration packages write wallet fixtures concurrently.
func Open(t *testing.T) (context.Context, *pgxpool.Pool) {
	t.Helper()
	dsn := os.Getenv("DATABASE_URL")
	require.NotEmpty(t, dsn, "DATABASE_URL must point to the integration database")
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	t.Cleanup(cancel)
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal("invalid integration database configuration")
	}
	admin, err := pgx.ConnectConfig(ctx, config.ConnConfig)
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, admin.Close(context.Background())) })
	name := "nfr5_" + uuid.NewString()
	identifier := pgx.Identifier{name}.Sanitize()
	_, err = admin.Exec(ctx, "CREATE DATABASE "+identifier)
	require.NoError(t, err)
	t.Cleanup(func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_, err := admin.Exec(cleanup, "DROP DATABASE "+identifier+" WITH (FORCE)")
		require.NoError(t, err)
	})
	config.ConnConfig.Database = name
	config.MaxConns = 8
	pool, err := pgxpool.NewWithConfig(ctx, config)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	// These integration suites live alongside the feature at internal/features/<feature>/tests.
	migrations, err := filepath.Glob(filepath.Join("..", "..", "..", "..", "migrations", "*.up.sql"))
	require.NoError(t, err)
	require.NotEmpty(t, migrations)
	for _, migration := range migrations {
		sql, err := os.ReadFile(migration)
		require.NoError(t, err)
		_, err = pool.Exec(ctx, string(sql))
		require.NoError(t, err, "migration %s", filepath.Base(migration))
	}
	return ctx, pool
}

// Storm releases 100 goroutines together and returns the result of each request in index order.
func Storm(request func(int) error) []error {
	errs := make([]error, Requests)
	var ready, done sync.WaitGroup
	ready.Add(Requests)
	start := make(chan struct{})
	for i := range errs {
		done.Go(func() {
			ready.Done()
			<-start
			errs[i] = request(i)
		})
	}
	ready.Wait()
	close(start)
	done.Wait()
	return errs
}

// Fund records opening coins in the ledger so the test can reconcile balances from zero.
func Fund(t *testing.T, ctx context.Context, pool *pgxpool.Pool, user uuid.UUID, amount int32) {
	t.Helper()
	require.NoError(t, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		return ledger.Credit(ctx, tx, user, amount, "NFR opening coins")
	}))
}

// AssertReconciled checks every wallet and both sides of each successful movement in one snapshot.
// PayOS order rows store the coin quantity in amount even though the currency label is VND.
func AssertReconciled(t *testing.T, ctx context.Context, pool *pgxpool.Pool) int {
	t.Helper()
	var wallets, negative, mismatches, orphans int
	err := pool.QueryRow(ctx, `
		WITH successful AS (
			SELECT "from", "to", amount, currency FROM public.transactions
			WHERE status = 'success' AND (currency = 'COIN' OR (currency <> 'COIN' AND payos_order_code IS NOT NULL))
		), movements AS (
			SELECT "to" AS party, amount::bigint AS delta FROM successful
			UNION ALL
			SELECT "from", -amount::bigint FROM successful WHERE currency = 'COIN'
		), net AS (
			SELECT party, sum(delta) AS balance FROM movements WHERE party <> 'system' GROUP BY party
		)
		SELECT count(*) FILTER (WHERE w.user_id IS NOT NULL),
		       count(*) FILTER (WHERE w.balance < 0),
		       count(*) FILTER (WHERE w.user_id IS NOT NULL AND w.balance <> coalesce(n.balance, 0)),
		       count(*) FILTER (WHERE w.user_id IS NULL)
		FROM public.wallets w FULL JOIN net n ON w.user_id::text = n.party`,
	).Scan(&wallets, &negative, &mismatches, &orphans)
	require.NoError(t, err)
	require.Positive(t, wallets)
	require.Zero(t, negative, "negative wallet balances")
	require.Zero(t, mismatches, "wallet balances that differ from their successful ledger movements")
	require.Zero(t, orphans, "successful ledger counterparties without wallets")
	return wallets
}
