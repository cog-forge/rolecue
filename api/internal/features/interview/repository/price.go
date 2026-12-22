package repository

import (
	"context"

	"github.com/google/uuid"
)

// PracticePrice resolves the practice price of one Candidate the same way a start does: their override in
// user_configs, otherwise fallback.
func (r *Repository) PracticePrice(ctx context.Context, candidateID uuid.UUID, fallback int32) (int32, error) {
	return resolvePracticeCoins(ctx, r.pool, candidateID, fallback)
}
