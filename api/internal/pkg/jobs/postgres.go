package jobs

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/pkg/dblock"
	"github.com/jackc/pgx/v5/pgxpool"
)

// lockKeyPrefix namespaces the jobs' advisory locks, so they never collide with the transaction locks
// other features take on hashed keys.
const lockKeyPrefix = "rolecue.jobs."

// PostgresLocker takes one PostgreSQL session advisory lock per job and run. The locks live on a
// connection outside the request pool, so a long run never takes a connection away from requests.
type PostgresLocker struct {
	locks *dblock.Locker
}

// NewPostgresLocker locks on the pool's database.
func NewPostgresLocker(pool *pgxpool.Pool) (*PostgresLocker, error) {
	if pool == nil {
		return nil, errors.New("jobs: a database pool is required")
	}
	return &PostgresLocker{locks: dblock.New(pool)}, nil
}

// TryLock tries the job's lock without waiting.
func (l *PostgresLocker) TryLock(ctx context.Context, name string) (func(), bool, error) {
	return l.locks.TryLock(ctx, lockKeyPrefix+name)
}
