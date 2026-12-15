package repository

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/zap"
)

// applicationExpiryLockKey names the advisory lock of the expiry pass. Only one pass runs at a time
// across API instances (KAN-214).
const (
	applicationExpiryLockKey = "application-expiry"
	expiryUnlockTimeout      = 5 * time.Second
)

// AutoRejectExpired runs one expiry pass and returns how many Applications it rejected. It is
// AutoRejectExpiredIDs without the ids.
func (r *Repository) AutoRejectExpired(ctx context.Context, now time.Time) (int, error) {
	ids, err := r.AutoRejectExpiredIDs(ctx, now)
	if err != nil {
		return 0, err
	}
	return len(ids), nil
}

// AutoRejectExpiredIDs rejects the interview_eligible Applications whose deadline is before now and whose
// interview has not completed, then closes the postings that became terminal (refund included). A session
// advisory lock serializes passes across instances, and each posting runs in its own transaction so an error
// on one posting (for example a refund failure) cannot roll back the expired Applications of other postings.
// Within each posting, locks are taken in the standard order (posting, then interviews, then Applications).
// It returns the ids of the Applications it rejected (KAN-219).
func (r *Repository) AutoRejectExpiredIDs(ctx context.Context, now time.Time) ([]uuid.UUID, error) {
	// Acquire a session advisory lock for the pass so each posting can commit independently while still
	// serializing concurrent instances.
	lockConn, err := r.pool.Acquire(ctx)
	if err != nil {
		return nil, internal(err)
	}
	var acquired bool
	if err := lockConn.QueryRow(ctx, "SELECT pg_try_advisory_lock(hashtextextended($1, 0))", applicationExpiryLockKey).Scan(&acquired); err != nil {
		lockConn.Release()
		return nil, internal(err)
	}
	if !acquired {
		lockConn.Release()
		return nil, nil
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), expiryUnlockTimeout)
		defer cancel()
		if _, err := lockConn.Exec(unlockCtx, "SELECT pg_advisory_unlock(hashtextextended($1, 0))", applicationExpiryLockKey); err != nil {
			// A connection that may still hold the lock must not return to the pool.
			_ = lockConn.Conn().Close(unlockCtx)
		}
		lockConn.Release()
	}()

	// A zero now means the database clock: deadlines are set with it, so the pass must judge them by it.
	at := pgtype.Timestamptz{Time: now, Valid: !now.IsZero()}
	postings, err := r.queries.ListPostingsWithExpiredApplications(ctx, at)
	if err != nil {
		return nil, internal(err)
	}
	reason := domain.ExpiryRejectReason
	var rejected []uuid.UUID
	var firstErr error
	for _, postingID := range postings {
		ids, perr := r.expirePosting(ctx, postingID, at, reason)
		if perr != nil {
			logger.FromContext(ctx).Error("application expiry failed for posting", logger.Op("application.expiry"),
				zap.String("posting_id", postingID.String()), logger.Cause(perr))
			if firstErr == nil {
				firstErr = perr
			}
			continue
		}
		rejected = append(rejected, ids...)
	}
	if len(rejected) == 0 && firstErr != nil {
		return nil, internal(firstErr)
	}
	return rejected, nil
}

func (r *Repository) expirePosting(ctx context.Context, postingID uuid.UUID, at pgtype.Timestamptz, reason string) ([]uuid.UUID, error) {
	var ids []uuid.UUID
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		status, err := q.LockPostingByID(ctx, postingID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return internal(err)
		}
		if _, err := q.LockUnfinishedInterviewsForExpiry(ctx, LockUnfinishedInterviewsForExpiryParams{
			JobPostingID: postingID, Now: at,
		}); err != nil {
			return internal(err)
		}
		ids, err = q.RejectExpiredApplications(ctx, RejectExpiredApplicationsParams{
			RejectReason: &reason, JobPostingID: postingID, Now: at,
		})
		if err != nil {
			return internal(err)
		}
		if len(ids) > 0 {
			logger.FromContext(ctx).Info("applications expiry applied in transaction", logger.Op("application.expiry"),
				zap.String("posting_id", postingID.String()), zap.Int("count", len(ids)),
				zap.String("reason", domain.ExpiryRejectReason))
		}
		if _, err := evaluateTerminalClose(ctx, q, postingID, status); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return ids, nil
}
