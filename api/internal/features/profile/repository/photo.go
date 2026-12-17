package repository

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/profile/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func (r *Repository) OwnsProfilePhoto(ctx context.Context, owner, key uuid.UUID) (bool, error) {
	found, err := r.queries.OwnsProfilePhoto(ctx, OwnsProfilePhotoParams{OwnerID: owner, Key: key})
	if err != nil {
		return false, profileError(err)
	}
	return found, nil
}

// UpdatePhoto serializes replacements and consumes the grant in the same transaction as the profile PATCH.
// If the commit result is uncertain, updated is populated so the caller will keep the new object.
func (r *Repository) UpdatePhoto(ctx context.Context, owner uuid.UUID, role string, patch domain.Patch, grant uuid.UUID, issuedAfter time.Time) (updated domain.Profile, previous uuid.UUID, err error) {
	beginner, ok := r.db.(interface {
		Begin(context.Context) (pgx.Tx, error)
	})
	if !ok {
		return updated, previous, apperror.New(apperror.CodeInternal, "profile storage cannot start a transaction")
	}
	err = pgx.BeginFunc(ctx, beginner, func(tx pgx.Tx) error {
		repo := NewRepository(tx)
		current, err := repo.queries.LockProfilePhoto(ctx, owner)
		if err != nil {
			return profileError(err)
		}
		if grant != uuid.Nil {
			count, err := repo.queries.ConsumePhotoUpload(ctx, ConsumePhotoUploadParams{
				OwnerID: owner, Key: grant, IssuedAfter: pgtype.Timestamptz{Time: issuedAfter, Valid: true},
			})
			if err != nil {
				return profileError(err)
			}
			if count == 0 {
				return domain.ErrPhotoUploadUnavailable
			}
		}
		updated, err = repo.Update(ctx, owner, role, patch)
		if current != nil {
			previous = *current
		}
		return err
	})
	var appErr *apperror.AppError
	if err != nil && !errors.As(err, &appErr) {
		err = profileError(err)
	}
	return updated, previous, err
}
