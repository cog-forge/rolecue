package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// SavePreviewSnapshot stores what a preview showed (15-minute lifetime, FR-S07): the source hashes the confirm
// compares against, and the result itself.
func (r *Repository) SavePreviewSnapshot(ctx context.Context, ownerID, postingID uuid.UUID, hashes map[string]string, result domain.BulkSavePreviewResult) (uuid.UUID, error) {
	h, err := json.Marshal(hashes)
	if err != nil {
		return uuid.Nil, err
	}
	res, err := json.Marshal(result)
	if err != nil {
		return uuid.Nil, err
	}
	var id uuid.UUID
	err = r.pool.QueryRow(ctx,
		`INSERT INTO public.bank_save_previews (owner_id, posting_id, source_hashes, result, semantic_status)
		 VALUES ($1, $2, $3, $4, $5) RETURNING id`,
		ownerID, postingID, h, res, result.SemanticStatus).Scan(&id)
	return id, err
}

// LoadPreviewHashes returns the source hashes of a live (unexpired) snapshot owned by the caller for this posting.
func (r *Repository) LoadPreviewHashes(ctx context.Context, ownerID, postingID, previewID uuid.UUID) (map[string]string, bool, error) {
	var raw []byte
	err := r.pool.QueryRow(ctx,
		`SELECT source_hashes FROM public.bank_save_previews
		 WHERE id = $1 AND owner_id = $2 AND posting_id = $3 AND expires_at > now()`,
		previewID, ownerID, postingID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	out := map[string]string{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, false, nil
	}
	return out, true, nil
}

// LoadPreviewTargets returns, per core question of a live snapshot, the bank question the preview matched it
// with: the only one a replace or a merge may write to.
func (r *Repository) LoadPreviewTargets(ctx context.Context, ownerID, postingID, previewID uuid.UUID) (map[uuid.UUID]uuid.UUID, error) {
	var raw []byte
	err := r.pool.QueryRow(ctx,
		`SELECT result FROM public.bank_save_previews
		 WHERE id = $1 AND owner_id = $2 AND posting_id = $3 AND expires_at > now()`,
		previewID, ownerID, postingID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var result domain.BulkSavePreviewResult
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, err
	}
	out := map[uuid.UUID]uuid.UUID{}
	for _, item := range result.Items {
		if item.Existing != nil {
			out[item.CoreQuestionID] = item.Existing.ID
		}
	}
	return out, nil
}
