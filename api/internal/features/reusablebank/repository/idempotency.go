package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// LoadIdempotentConfirm returns the stored response of an earlier confirm with the same key (FR-S08).
func (r *Repository) LoadIdempotentConfirm(ctx context.Context, ownerID uuid.UUID, key string) (domain.BulkSaveConfirmResult, bool, error) {
	var raw []byte
	err := r.pool.QueryRow(ctx,
		`SELECT response FROM public.bank_save_idempotency WHERE owner_id = $1 AND key = $2`, ownerID, key).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.BulkSaveConfirmResult{}, false, nil
	}
	if err != nil {
		return domain.BulkSaveConfirmResult{}, false, err
	}
	var out domain.BulkSaveConfirmResult
	if err := json.Unmarshal(raw, &out); err != nil {
		return domain.BulkSaveConfirmResult{}, false, nil
	}
	return out, true, nil
}

// StoreIdempotentConfirm remembers the response for later retries with the same key.
func (r *Repository) StoreIdempotentConfirm(ctx context.Context, ownerID uuid.UUID, key string, result domain.BulkSaveConfirmResult) error {
	raw, err := json.Marshal(result)
	if err != nil {
		return err
	}
	_, err = r.pool.Exec(ctx,
		`INSERT INTO public.bank_save_idempotency (owner_id, key, response) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
		ownerID, key, raw)
	return err
}
