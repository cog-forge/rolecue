// Package dblock takes PostgreSQL session advisory locks for background work without tying up the
// request pool: every lock of one Locker lives on a single connection of its own, which exists only
// while at least one lock is held.
package dblock

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// unlockTimeout bounds the release of a lock. It runs on a fresh context, so a run cancelled by shutdown
// still releases its lock.
const unlockTimeout = 5 * time.Second

// Locker is safe for concurrent use. PostgreSQL releases its locks by itself when the connection or the
// process dies, so a crashed instance never blocks the work.
type Locker struct {
	config *pgx.ConnConfig

	mu   sync.Mutex
	conn *pgx.Conn
	// held guards against this process taking a key twice: session locks are reentrant.
	held map[string]bool
}

// New builds a Locker that connects with the pool's settings.
func New(pool *pgxpool.Pool) *Locker {
	return &Locker{config: pool.Config().ConnConfig, held: make(map[string]bool)}
}

// TryLock tries the key's lock without waiting. unlock is non-nil only when acquired is true.
func (l *Locker) TryLock(ctx context.Context, key string) (unlock func(), acquired bool, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.held[key] {
		return nil, false, nil
	}
	if l.conn == nil || l.conn.IsClosed() {
		conn, err := pgx.ConnectConfig(ctx, l.config.Copy())
		if err != nil {
			return nil, false, err
		}
		l.conn = conn
	}
	if err := l.conn.QueryRow(ctx, "SELECT pg_try_advisory_lock(hashtextextended($1, 0))", key).Scan(&acquired); err != nil {
		l.closeLocked()
		return nil, false, err
	}
	if !acquired {
		l.closeIfIdle()
		return nil, false, nil
	}
	l.held[key] = true
	var once sync.Once
	return func() { once.Do(func() { l.unlock(key) }) }, true, nil
}

func (l *Locker) unlock(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.held, key)
	if l.conn == nil || l.conn.IsClosed() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), unlockTimeout)
	defer cancel()
	var released bool
	err := l.conn.QueryRow(ctx, "SELECT pg_advisory_unlock(hashtextextended($1, 0))", key).Scan(&released)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		// A connection that may still hold the lock is closed, which ends the session and releases it.
		l.closeLocked()
		return
	}
	l.closeIfIdle()
}

func (l *Locker) closeIfIdle() {
	if len(l.held) == 0 {
		l.closeLocked()
	}
}

func (l *Locker) closeLocked() {
	if l.conn == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), unlockTimeout)
	defer cancel()
	_ = l.conn.Close(ctx)
	l.conn = nil
}
