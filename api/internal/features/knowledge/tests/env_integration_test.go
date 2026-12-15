//go:build integration

package tests

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// env is one test's database connection. Every row a test inserts is removed by its own cleanup.
type env struct {
	t    *testing.T
	ctx  context.Context
	pool *pgxpool.Pool
}

func newEnv(t *testing.T) *env {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set (load ../.env)")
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
	return &env{t: t, ctx: ctx, pool: pool}
}

func (e *env) exec(sql string, args ...any) {
	e.t.Helper()
	if _, err := e.pool.Exec(e.ctx, sql, args...); err != nil {
		e.t.Fatalf("%s: %v", sql, err)
	}
}

// user adds a user with the role; cleanup removes it and, through the cascades, what it owns.
func (e *env) user(role string) uuid.UUID {
	e.t.Helper()
	id := uuid.New()
	e.exec(`INSERT INTO public.users (id, name, email, role, email_verified) VALUES ($1, 'knowledge test', $2, $3, true)`,
		id, fmt.Sprintf("knowledge-%s@example.test", id), role)
	e.t.Cleanup(func() {
		_, _ = e.pool.Exec(context.Background(), `DELETE FROM public.recruiter_documents WHERE recruiter_id = $1`, id)
		_, _ = e.pool.Exec(context.Background(), `DELETE FROM public.users WHERE id = $1`, id)
	})
	return id
}

// sqlState returns the PostgreSQL error code of err, or "" when it is not a database error.
func sqlState(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code
	}
	return ""
}
