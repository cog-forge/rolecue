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
	// CapacityGraceDays is the warning time between a block expiring and the questions over the limit being archived.
	CapacityGraceDays = 14
	// CapacityPurgeDays is how long a question archived for expired capacity is kept before it is deleted.
	CapacityPurgeDays = 30
	// capacityArchiveReason marks the questions the expiry job archived.
	capacityArchiveReason = "capacity_expired"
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
	ExpiredAt  time.Time `json:"expired_at"`
	ArchivesAt time.Time `json:"archives_at"`
	// Questions is how many of the newest questions will be archived if nothing changes.
	Questions int64 `json:"questions"`
}

// CapacityStatus is what the recruiter sees about bought capacity.
type CapacityStatus struct {
	QuestionsPerCoin int             `json:"questions_per_coin"`
	PeriodDays       int             `json:"period_days"`
	GraceDays        int             `json:"grace_days"`
	PurgeDays        int             `json:"purge_days"`
	Blocks           []CapacityBlock `json:"blocks"`
	// Warning is null when nothing is about to be archived.
	Warning *CapacityWarning `json:"warning"`
	// Archived counts the questions archived for expired capacity and not yet deleted; PurgesAt is when the
	// first of them is deleted.
	Archived int64      `json:"archived"`
	PurgesAt *time.Time `json:"purges_at"`
}

// overLimit is how many questions expired capacity leaves to archive: never more than the expired blocks
// added, so a limit lowered for another reason archives nothing.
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
		GraceDays: CapacityGraceDays, PurgeDays: CapacityPurgeDays, Blocks: []CapacityBlock{},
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
			(SELECT count(*) FROM public.reusable_questions WHERE owner_id = $1 AND is_active)`,
		owner, KeyMaxActive, fallbackMaxActive).Scan(&expiredAt, &lapsed, &limit, &active); err != nil {
		return CapacityStatus{}, err
	}
	if over := overLimit(active, limit, lapsed); expiredAt != nil && over > 0 {
		out.Warning = &CapacityWarning{ExpiredAt: *expiredAt, ArchivesAt: expiredAt.AddDate(0, 0, CapacityGraceDays), Questions: over}
	}

	var firstArchived *time.Time
	if err := s.pool.QueryRow(ctx, `SELECT count(*), min(capacity_archived_at) FROM public.reusable_questions
		WHERE owner_id = $1 AND NOT is_active AND capacity_archived_at IS NOT NULL`, owner).Scan(&out.Archived, &firstArchived); err != nil {
		return CapacityStatus{}, err
	}
	if firstArchived != nil {
		at := firstArchived.AddDate(0, 0, CapacityPurgeDays)
		out.PurgesAt = &at
	}
	return out, nil
}

// EnforceCapacityExpiry is the system job: it archives the questions over the limit once a block's grace time
// ran out, then deletes the ones archived that way for longer than CapacityPurgeDays. It reports how many
// questions it archived or deleted. One account's failure does not stop the others.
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
		n, err := s.archiveOverLimit(ctx, owner, now, cutoff)
		if err != nil {
			failures = append(failures, err)
			continue
		}
		changed += n
	}

	purged, err := s.pool.Query(ctx, `DELETE FROM public.reusable_questions
		WHERE NOT is_active AND capacity_archived_at IS NOT NULL AND capacity_archived_at <= $1
		RETURNING owner_id`, now.AddDate(0, 0, -CapacityPurgeDays))
	if err != nil {
		return changed, errors.Join(append(failures, err)...)
	}
	deletedFor, err := pgx.CollectRows(purged, pgx.RowTo[uuid.UUID])
	if err != nil {
		return changed, errors.Join(append(failures, err)...)
	}
	seen := map[uuid.UUID]bool{}
	for _, owner := range deletedFor {
		if !seen[owner] {
			seen[owner] = true
			s.bumpOwner(owner, true)
		}
	}
	return changed + len(deletedFor), errors.Join(failures...)
}

func (s *Service) archiveOverLimit(ctx context.Context, owner uuid.UUID, now, cutoff time.Time) (int, error) {
	archived := 0
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// The same lock every bank writer takes, so the count cannot move under the archive.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, "reusable_qbank:"+owner.String()); err != nil {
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
				(SELECT count(*) FROM public.reusable_questions WHERE owner_id = $1 AND is_active)`,
			owner, KeyMaxActive, fallbackMaxActive).Scan(&limit, &active); err != nil {
			return err
		}
		over := overLimit(active, limit, lapsed)
		if over == 0 {
			return nil
		}
		tag, err := tx.Exec(ctx, `UPDATE public.reusable_questions
			SET is_active = false, archive_reason = $2, archive_note = 'The monthly capacity plan expired',
			    capacity_archived_at = $3, updated_at = now()
			WHERE id IN (SELECT id FROM public.reusable_questions WHERE owner_id = $1 AND is_active
			             ORDER BY created_at DESC, number DESC LIMIT $4)`,
			owner, capacityArchiveReason, now, over)
		if err != nil {
			return err
		}
		archived = int(tag.RowsAffected())
		return nil
	})
	if err != nil {
		return 0, err
	}
	s.Ents.Invalidate(owner)
	if archived > 0 {
		s.bumpOwner(owner, true)
	}
	return archived, nil
}
