//go:build integration

// Package tests runs the AI cost ledger against a real Postgres. The ledger tables are shared, so every test
// uses its own provider names and its own far-off month, and removes exactly the rows it wrote.
package tests

import (
	"context"
	"fmt"
	"math/rand/v2"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// aiCostTestLock is the advisory lock every AI cost integration test holds.
const aiCostTestLock = 4276396

type env struct {
	ctx      context.Context
	pool     *pgxpool.Pool
	admin    uuid.UUID
	provider string    // unique, so cleanup removes only this test's calls and prices
	month    time.Time // first instant of a month no real row falls in
}

func newEnv(t *testing.T) *env {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("database not reachable: %v", err)
	}
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, int64(aiCostTestLock)); err != nil {
		t.Fatal(err)
	}
	e := &env{
		ctx: ctx, pool: pool, admin: uuid.New(), provider: "test-" + uuid.NewString(),
		month: time.Date(2100+rand.IntN(800), time.Month(1+rand.IntN(12)), 1, 0, 0, 0, 0, time.UTC),
	}
	e.exec(t, `INSERT INTO public.users (id, name, email, role, email_verified) VALUES ($1, 'Cost Admin', $2, 'admin', true)`,
		e.admin, fmt.Sprintf("ai-cost-%s@example.test", e.admin))
	t.Cleanup(func() {
		bg := context.Background()
		for _, q := range []string{
			`DELETE FROM public.ai_usage_calls WHERE provider LIKE $1`,
			`DELETE FROM public.ai_price_rates WHERE provider LIKE $1`,
			`DELETE FROM public.ai_free_quotas WHERE provider LIKE $1`,
		} {
			if _, err := pool.Exec(bg, q, e.provider+"%"); err != nil {
				t.Errorf("cleanup: %v", err)
			}
		}
		for _, q := range []string{
			`DELETE FROM public.ai_cost_thresholds WHERE updated_by = $1`,
			`DELETE FROM public.ai_fx_rates WHERE created_by = $1`,
			`DELETE FROM public.ai_reprice_runs WHERE run_by = $1`,
			`DELETE FROM public.ai_reconciliations WHERE created_by = $1`,
			`DELETE FROM public.users WHERE id = $1`,
		} {
			if _, err := pool.Exec(bg, q, e.admin); err != nil {
				t.Errorf("cleanup: %v", err)
			}
		}
		if _, err := pool.Exec(bg, `DELETE FROM public.ai_cost_alerts WHERE month = $1`, e.month); err != nil {
			t.Errorf("cleanup alerts: %v", err)
		}
		if _, err := conn.Exec(bg, `SELECT pg_advisory_unlock($1)`, int64(aiCostTestLock)); err != nil {
			t.Errorf("unlock: %v", err)
		}
		conn.Release()
	})
	return e
}

func (e *env) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := e.pool.Exec(e.ctx, sql, args...); err != nil {
		t.Fatal(err)
	}
}

// text reads one value as text; a SQL NULL is returned as "null".
func (e *env) text(t *testing.T, sql string, args ...any) string {
	t.Helper()
	var v *string
	if err := e.pool.QueryRow(e.ctx, sql, args...).Scan(&v); err != nil {
		t.Fatal(err)
	}
	if v == nil {
		return "null"
	}
	return *v
}
