package dblock

import (
	"context"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/testsupport/fakepg"
	"github.com/jackc/pgx/v5/pgxpool"
)

// A held lock must not consume the request pool, and no connection may linger once every lock is free.
func TestLocksStayOutsideThePool(t *testing.T) {
	server := fakepg.Start(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	config, err := pgxpool.ParseConfig(server.DSN())
	if err != nil {
		t.Fatal(err)
	}
	config.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	locker := New(pool)

	first, ok, err := locker.TryLock(ctx, "first")
	if err != nil || !ok {
		t.Fatalf("first lock ok=%v err=%v", ok, err)
	}
	second, ok, err := locker.TryLock(ctx, "second")
	if err != nil || !ok {
		t.Fatalf("second lock ok=%v err=%v", ok, err)
	}
	if _, again, err := locker.TryLock(ctx, "first"); again || err != nil {
		t.Fatalf("a held key was taken twice: ok=%v err=%v", again, err)
	}
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("the only pool connection must stay free for requests: %v", err)
	}
	conn.Release()
	if got := len(server.Startups()); got != 2 {
		t.Fatalf("connections = %d, want one for both locks and one for the pool", got)
	}

	first()
	first()
	second()
	// Only the pool's idle connection is left.
	deadline := time.Now().Add(2 * time.Second)
	for server.Open() != 1 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if got := server.Open(); got != 1 {
		t.Fatalf("open connections = %d, want the lock connection closed", got)
	}
}
