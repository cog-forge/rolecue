package qbank2

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// withRoom runs create for a Recruiter only while their limit of key has room. The owner lock keeps two
// requests from both taking the last place. Admins (owner nil) manage the system lists, which have no limit.
func (s *Service) withRoom(ctx context.Context, owner *uuid.UUID, key, countSQL string, create func(tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if owner != nil {
			if err := lockOwner(ctx, tx, *owner); err != nil {
				return err
			}
			var used int64
			if err := tx.QueryRow(ctx, countSQL, *owner).Scan(&used); err != nil {
				return err
			}
			if err := s.Ents.Require(ctx, *owner, key, used); err != nil {
				return err
			}
		}
		return create(tx)
	})
}

// rowQuerier is the part of the pool and of a transaction that a single-row write needs.
type rowQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

// writeWithinLimit runs an update of a Recruiter's own list entry. Bringing an archived entry back counts
// like adding one, so it needs room under the same limit: without this, archive, create, restore passes it.
func (s *Service) writeWithinLimit(ctx context.Context, userID uuid.UUID, role string, restore *bool, table, key string,
	id uuid.UUID, write func(rowQuerier) error,
) error {
	if role != "recruiter" || restore == nil || *restore {
		return write(s.pool)
	}
	var archived bool
	err := s.pool.QueryRow(ctx, "SELECT archived_at IS NOT NULL FROM public."+table+" WHERE id = $1 AND owner_id = $2", id, userID).Scan(&archived)
	// A missing row is left to the write, which reports it as not found.
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !archived) {
		return write(s.pool)
	}
	if err != nil {
		return err
	}
	return s.withRoom(ctx, &userID, key, "SELECT count(*) FROM public."+table+" WHERE owner_id=$1 AND archived_at IS NULL",
		func(tx pgx.Tx) error { return write(tx) })
}
