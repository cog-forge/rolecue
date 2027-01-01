package qbank2

import (
	"context"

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
