package repository

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/google/uuid"
)

const (
	// lshInlineSignLimit bounds the signing done inside one preview request; the background backfill does the rest.
	lshInlineSignLimit = 5000
	lshBackfillBatch   = 5000
	// lshCandidateLimit caps candidates per item. LSH returns few rows (they share a band), so this is a guard.
	lshCandidateLimit = 50
	// unsignedFallbackTimeout keeps the transitional token-overlap query from stalling a preview; on timeout the
	// duplicate check degrades to "not checked" (N-6) instead of failing the request.
	unsignedFallbackTimeout = 3 * time.Second
)

type signRow struct {
	ID uuid.UUID `json:"id"`
	O  uuid.UUID `json:"o"`
	B  []int64   `json:"b"`
}

func (r *Repository) signRows(ctx context.Context, rows []ClaimSignQueueRow) error {
	if len(rows) == 0 {
		return nil
	}
	payload := make([]signRow, 0, len(rows))
	for _, row := range rows {
		b := questiontext.LSHBuckets(row.OwnerID, row.SearchTokens)
		if b == nil {
			// Too short for LSH: store an empty array so the row leaves the unsigned set.
			b = []int64{}
		}
		payload = append(payload, signRow{ID: row.ID, O: row.OwnerID, B: b})
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return r.queries.StoreSignatures(ctx, raw)
}

// SignPending signs up to limit unsigned questions (of one owner, or of everyone when ownerID is nil).
func (r *Repository) SignPending(ctx context.Context, ownerID *uuid.UUID, limit int32) (int, error) {
	var n int
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		rows, err := q.ClaimSignQueue(ctx, ClaimSignQueueParams{OwnerID: ownerID, BatchLimit: limit})
		if err != nil {
			return err
		}
		n = len(rows)
		r2 := &Repository{pool: r.pool, queries: q}
		return r2.signRows(ctx, rows)
	})
	if err != nil {
		return 0, persistenceError(err)
	}
	return n, nil
}

// RunLSHBackfill signs every unsigned question in small batches and returns when none are left. It is safe to run
// concurrently with requests: each batch is one short UPDATE and rows already signed are skipped.
func (r *Repository) RunLSHBackfill(ctx context.Context) {
	log := logger.FromContext(ctx)
	total := 0
	for ctx.Err() == nil {
		n, err := r.SignPending(ctx, nil, lshBackfillBatch)
		if err != nil {
			log.Warn("question bank lsh backfill failed", logger.Op("reusablebank.lsh_backfill"), logger.String("error", err.Error()))
			return
		}
		total += n
		if n < lshBackfillBatch {
			break
		}
		time.Sleep(20 * time.Millisecond) // yield to request traffic
	}
	if total > 0 {
		log.Info("question bank lsh backfill finished", logger.Op("reusablebank.lsh_backfill"), logger.String("signed", itoa(total)))
	}
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func toNearDup(rows []FindNearDuplicateCandidatesBatchRow, out [][]domain.NearDupCandidate) {
	for _, row := range rows {
		idx := int(row.Idx)
		if idx < 0 || idx >= len(out) {
			continue
		}
		out[idx] = append(out[idx], domain.NearDupCandidate{
			Existing: domain.ExistingSummary{
				ID:             row.ID,
				Content:        row.Content,
				RubricID:       row.RubricID,
				ExpectedAnswer: row.ExpectedAnswer,
				Tags:           nonNilStrings(row.Tags),
				LevelID:        row.LevelID,
				Difficulty:     row.Difficulty,
				UpdatedAt:      row.UpdatedAt.Time,
			},
			SearchTokens: nonNilStrings(row.SearchTokens),
		})
	}
}

// FindNearDuplicateCandidatesLSH returns lexical candidates for each token set (same index) using the MinHash LSH
// index: sub-linear in the size of the bank. Rows not signed yet are signed first (bounded) or, for the remainder,
// checked by the older token-overlap query under a short timeout.
func (r *Repository) FindNearDuplicateCandidatesLSH(ctx context.Context, ownerID uuid.UUID, tokenSets [][]string) ([][]domain.NearDupCandidate, error) {
	out := make([][]domain.NearDupCandidate, len(tokenSets))
	if len(tokenSets) == 0 {
		return out, nil
	}
	if _, err := r.SignPending(ctx, &ownerID, lshInlineSignLimit); err != nil {
		return nil, err
	}

	var longIdx, shortIdx []int
	var buckets [][]int64
	var shortSets [][]string
	for i, tokens := range tokenSets {
		if b := questiontext.LSHBuckets(ownerID, tokens); b != nil {
			longIdx = append(longIdx, i)
			buckets = append(buckets, b)
		} else if len(tokens) > 0 {
			shortIdx = append(shortIdx, i)
			shortSets = append(shortSets, tokens)
		}
	}

	merge := func(idxMap []int, rows []FindNearDuplicateCandidatesBatchRow) {
		remapped := make([]FindNearDuplicateCandidatesBatchRow, 0, len(rows))
		for _, row := range rows {
			if int(row.Idx) < len(idxMap) {
				row.Idx = int32(idxMap[row.Idx])
				remapped = append(remapped, row)
			}
		}
		toNearDup(remapped, out)
	}

	if len(buckets) > 0 {
		raw, err := json.Marshal(buckets)
		if err != nil {
			return nil, persistenceError(err)
		}
		rows, err := r.queries.FindLSHCandidatesBatch(ctx, FindLSHCandidatesBatchParams{OwnerID: ownerID, Items: raw, CandidateLimit: lshCandidateLimit})
		if err != nil {
			return nil, persistenceError(err)
		}
		conv := make([]FindNearDuplicateCandidatesBatchRow, len(rows))
		for i, row := range rows {
			conv[i] = FindNearDuplicateCandidatesBatchRow(row)
		}
		merge(longIdx, conv)
	}
	if len(shortSets) > 0 {
		raw, err := json.Marshal(shortSets)
		if err != nil {
			return nil, persistenceError(err)
		}
		rows, err := r.queries.FindShortQuestionCandidatesBatch(ctx, FindShortQuestionCandidatesBatchParams{OwnerID: ownerID, Items: raw, CandidateLimit: lshCandidateLimit})
		if err != nil {
			return nil, persistenceError(err)
		}
		conv := make([]FindNearDuplicateCandidatesBatchRow, len(rows))
		for i, row := range rows {
			conv[i] = FindNearDuplicateCandidatesBatchRow(row)
		}
		merge(shortIdx, conv)
	}

	// Rows still waiting for a signature (a large backlog the background backfill has not reached yet).
	if pending, err := r.queries.CountSignQueue(ctx, ownerID); err == nil && pending > 0 && len(longIdx) > 0 {
		fctx, cancel := context.WithTimeout(ctx, unsignedFallbackTimeout)
		defer cancel()
		sets := make([][]string, len(longIdx))
		for i, idx := range longIdx {
			sets[i] = tokenSets[idx]
		}
		raw, _ := json.Marshal(sets)
		rows, err := r.queries.FindUnsignedCandidatesBatch(fctx, FindUnsignedCandidatesBatchParams{OwnerID: ownerID, Items: raw, CandidateLimit: domain.MaxNearDupCandidates})
		if err != nil {
			return nil, persistenceError(err)
		}
		conv := make([]FindNearDuplicateCandidatesBatchRow, len(rows))
		for i, row := range rows {
			conv[i] = FindNearDuplicateCandidatesBatchRow(row)
		}
		merge(longIdx, conv)
	}
	return out, nil
}

// SetLSHEnabled switches the lexical check between the LSH index (default) and the older token-overlap scan.
// It is the rollback flag of spec §5.4 (qbank.lsh_enabled).
func (r *Repository) SetLSHEnabled(on bool) { r.lshOff = !on }

// FindLexicalCandidates is the lexical detector's lookup: LSH unless disabled.
func (r *Repository) FindLexicalCandidates(ctx context.Context, ownerID uuid.UUID, tokenSets [][]string) ([][]domain.NearDupCandidate, error) {
	if r.lshOff {
		return r.FindNearDuplicateCandidatesBatch(ctx, ownerID, tokenSets)
	}
	return r.FindNearDuplicateCandidatesLSH(ctx, ownerID, tokenSets)
}

// RunMaintenance keeps the bank's background work going until ctx ends: it signs newly saved questions every few
// seconds (the signing queue is filled by a trigger, so a save never waits for it) and removes expired save
// previews and old idempotency records once an hour.
func (r *Repository) RunMaintenance(ctx context.Context) {
	r.RunLSHBackfill(ctx)
	sign := time.NewTicker(10 * time.Second)
	retain := time.NewTicker(time.Hour)
	defer sign.Stop()
	defer retain.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-sign.C:
			r.RunLSHBackfill(ctx)
		case <-retain.C:
			r.PurgeExpiredSaveState(ctx)
		}
	}
}

// PurgeExpiredSaveState deletes save previews past their expiry and idempotency records older than a day.
func (r *Repository) PurgeExpiredSaveState(ctx context.Context) {
	log := logger.FromContext(ctx)
	prev, err := r.pool.Exec(ctx, `DELETE FROM public.bank_save_previews WHERE expires_at < now()`)
	if err != nil {
		log.Warn("question bank retention failed", logger.Op("reusablebank.retention"), logger.String("error", err.Error()))
		return
	}
	idem, err := r.pool.Exec(ctx, `DELETE FROM public.bank_save_idempotency WHERE created_at < now() - interval '24 hours'`)
	if err != nil {
		log.Warn("question bank retention failed", logger.Op("reusablebank.retention"), logger.String("error", err.Error()))
		return
	}
	if n := prev.RowsAffected() + idem.RowsAffected(); n > 0 {
		log.Info("question bank retention finished", logger.Op("reusablebank.retention"), logger.String("deleted", itoa(int(n))))
	}
}
