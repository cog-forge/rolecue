package qbank2

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	// CapacityPeriodDays is how long one purchased capacity block lasts.
	CapacityPeriodDays = 30
	// CapacityGraceDays is the warning time between a block expiring and the questions over the limit being deleted.
	CapacityGraceDays = 14
	// capacityOwnersPerRun bounds one pass; the rest is taken by the next one.
	capacityOwnersPerRun = 100
)

// CapacityBlock is one purchase that has not expired yet; StartsAt is in the future for an early renewal.
type CapacityBlock struct {
	Coins     int       `json:"coins"`
	Questions int       `json:"questions"`
	StartsAt  time.Time `json:"starts_at"`
	ExpiresAt time.Time `json:"expires_at"`
}

// CapacityWarning is set while the bank is over its limit because capacity expired and the grace time runs.
type CapacityWarning struct {
	ExpiredAt time.Time `json:"expired_at"`
	DeletesAt time.Time `json:"deletes_at"`
	// Questions is how many questions, picked at random, will be deleted if nothing changes.
	Questions int64 `json:"questions"`
}

// CapacityStatus is what the recruiter sees about bought capacity.
type CapacityStatus struct {
	QuestionsPerCoin int             `json:"questions_per_coin"`
	PeriodDays       int             `json:"period_days"`
	GraceDays        int             `json:"grace_days"`
	Blocks           []CapacityBlock `json:"blocks"`
	// Warning is null when nothing is about to be deleted.
	Warning *CapacityWarning `json:"warning"`
}

// overLimit is how many questions expired capacity leaves to delete: never more than the expired blocks
// added, so a limit lowered for another reason deletes nothing.
func overLimit(active, limit, lapsed int64) int64 {
	return max(min(active-limit, lapsed), 0)
}

// CapacityStatus reads the recruiter's bought capacity and what its expiry will do.
func (s *Service) CapacityStatus(ctx context.Context, owner uuid.UUID, role string) (CapacityStatus, error) {
	if err := requireRecruiter(role); err != nil {
		return CapacityStatus{}, err
	}
	out := CapacityStatus{
		QuestionsPerCoin: QuestionsPerCoin, PeriodDays: CapacityPeriodDays,
		GraceDays: CapacityGraceDays, Blocks: []CapacityBlock{},
	}
	rows, err := s.pool.Query(ctx, `SELECT coins, questions, starts_at, expires_at FROM public.bank_capacity_purchases
		WHERE owner_id = $1 AND expires_at > now() ORDER BY expires_at, starts_at`, owner)
	if err != nil {
		return CapacityStatus{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var b CapacityBlock
		if err := rows.Scan(&b.Coins, &b.Questions, &b.StartsAt, &b.ExpiresAt); err != nil {
			return CapacityStatus{}, err
		}
		out.Blocks = append(out.Blocks, b)
	}
	if err := rows.Err(); err != nil {
		return CapacityStatus{}, err
	}

	var expiredAt *time.Time
	var lapsed, limit, active int64
	if err := s.pool.QueryRow(ctx, `SELECT
			(SELECT min(expires_at) FROM public.bank_capacity_purchases WHERE owner_id = $1 AND enforced_at IS NULL AND expires_at <= now()),
			(SELECT COALESCE(sum(questions), 0)::bigint FROM public.bank_capacity_purchases WHERE owner_id = $1 AND enforced_at IS NULL AND expires_at <= now()),
			public.resolve_entitlement_int($1, $2, $3)::bigint,
			(SELECT count(*) FROM public.reusable_questions WHERE owner_id = $1)`,
		owner, KeyMaxActive, fallbackMaxActive).Scan(&expiredAt, &lapsed, &limit, &active); err != nil {
		return CapacityStatus{}, err
	}
	if over := overLimit(active, limit, lapsed); expiredAt != nil && over > 0 {
		out.Warning = &CapacityWarning{ExpiredAt: *expiredAt, DeletesAt: expiredAt.AddDate(0, 0, CapacityGraceDays), Questions: over}
	}
	return out, nil
}

// EnforceCapacityExpiry is the system job: once a block's grace time ran out, it deletes as many questions
// as that leaves over the limit, picked at random (owner decision, 2027-01-01: no archive step). Buying enough
// capacity in time keeps everything. It reports how many questions it deleted. One account's failure does not
// stop the others.
func (s *Service) EnforceCapacityExpiry(ctx context.Context, now time.Time) (int, error) {
	cutoff := now.AddDate(0, 0, -CapacityGraceDays)
	rows, err := s.pool.Query(ctx, `SELECT DISTINCT owner_id FROM public.bank_capacity_purchases
		WHERE enforced_at IS NULL AND expires_at <= $1 LIMIT $2`, cutoff, capacityOwnersPerRun)
	if err != nil {
		return 0, err
	}
	owners, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return 0, err
	}
	changed := 0
	var failures []error
	for _, owner := range owners {
		n, err := s.deleteOverLimit(ctx, owner, now, cutoff)
		if err != nil {
			failures = append(failures, err)
			continue
		}
		changed += n
	}
	return changed, errors.Join(failures...)
}

func (s *Service) deleteOverLimit(ctx context.Context, owner uuid.UUID, now, cutoff time.Time) (int, error) {
	deleted := 0
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// The same lock every bank writer takes, so the count cannot move under the delete.
		if err := lockOwner(ctx, tx, owner); err != nil {
			return err
		}
		var lapsed, limit, active int64
		if err := tx.QueryRow(ctx, `WITH done AS (
				UPDATE public.bank_capacity_purchases SET enforced_at = $2
				WHERE owner_id = $1 AND enforced_at IS NULL AND expires_at <= $3
				RETURNING questions)
			SELECT COALESCE(sum(questions), 0)::bigint FROM done`, owner, now, cutoff).Scan(&lapsed); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT public.resolve_entitlement_int($1, $2, $3)::bigint,
				(SELECT count(*) FROM public.reusable_questions WHERE owner_id = $1)`,
			owner, KeyMaxActive, fallbackMaxActive).Scan(&limit, &active); err != nil {
			return err
		}
		over := overLimit(active, limit, lapsed)
		if over == 0 {
			return nil
		}
		tag, err := tx.Exec(ctx, `DELETE FROM public.reusable_questions
			WHERE id IN (SELECT id FROM public.reusable_questions WHERE owner_id = $1 ORDER BY random() LIMIT $2)`, owner, over)
		if err != nil {
			return err
		}
		deleted = int(tag.RowsAffected())
		return nil
	})
	if err != nil {
		return 0, err
	}
	s.Ents.Invalidate(owner)
	if deleted > 0 {
		s.bumpOwner(owner, true)
	}
	return deleted, nil
}
