package qbank2

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// QuestionsPerCoin is the price of Question Bank capacity: one interview coin buys this many more active questions
// for CapacityPeriodDays. It is one named constant so the price is changed in one place.
const QuestionsPerCoin = 100

// fallbackMaxActive is the limit when no setting at all says otherwise.
const fallbackMaxActive = 100

// MaxCoinsPerPurchase keeps one request from draining a wallet by a typo; a recruiter who needs more buys again.
const MaxCoinsPerPurchase = 1000

// CapacityPurchase is the result of one purchase (or of its replay).
type CapacityPurchase struct {
	ID               uuid.UUID `json:"id" format:"uuid"`
	Coins            int       `json:"coins"`
	Questions        int       `json:"questions"`
	QuestionsPerCoin int       `json:"questions_per_coin"`
	Limit            int64     `json:"limit"`
	PurchasedTotal   int64     `json:"purchased_total"`
	Replayed         bool      `json:"replayed"`
	StartsAt         time.Time `json:"starts_at"`
	ExpiresAt        time.Time `json:"expires_at"`
}

// PurchaseCapacity buys coins * QuestionsPerCoin more active questions for CapacityPeriodDays. The period starts
// now, or with renew after the last block the account already has.
//
// The purchase row and the wallet debit commit together: the row is inserted first (a repeated idempotency key
// matches it and returns the earlier purchase without charging again), then the wallet is debited, so a low balance
// (INSUFFICIENT_BALANCE) rolls the row back too. Bought capacity is not refundable.
func (s *Service) PurchaseCapacity(ctx context.Context, owner uuid.UUID, role string, coins int, idempotencyKey string, renew bool) (CapacityPurchase, error) {
	if err := requireRecruiter(role); err != nil {
		return CapacityPurchase{}, err
	}
	if coins < 1 || coins > MaxCoinsPerPurchase {
		return CapacityPurchase{}, invalid(fmt.Sprintf("coins must be a whole number from 1 to %d", MaxCoinsPerPurchase))
	}
	if n := len(idempotencyKey); n < 8 || n > 80 {
		return CapacityPurchase{}, invalid("idempotency_key must be 8 to 80 characters")
	}
	questions := coins * QuestionsPerCoin

	var out CapacityPurchase
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return CapacityPurchase{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var id uuid.UUID
	err = tx.QueryRow(ctx, `INSERT INTO public.bank_capacity_purchases (owner_id, coins, questions, idempotency_key, starts_at, expires_at)
		SELECT $1, $2, $3, $4, p.start, p.start + make_interval(days => $6)
		FROM (SELECT CASE WHEN $5 THEN GREATEST(now(), COALESCE((SELECT max(expires_at) FROM public.bank_capacity_purchases
		             WHERE owner_id = $1), now())) ELSE now() END AS start) AS p
		ON CONFLICT (owner_id, idempotency_key) DO NOTHING RETURNING id, starts_at, expires_at`,
		owner, coins, questions, idempotencyKey, renew, CapacityPeriodDays).Scan(&id, &out.StartsAt, &out.ExpiresAt)
	switch {
	case err == nil:
		description := fmt.Sprintf("Question Bank capacity: %d questions for %d coin(s)", questions, coins)
		if err := ledger.DebitKeyed(ctx, tx, owner, int32(coins), description, "qbank-capacity-"+idempotencyKey); err != nil {
			return CapacityPurchase{}, err
		}
	case errors.Is(err, pgx.ErrNoRows):
		// The same key was used before: reject a conflicting coin count, otherwise report that purchase without charging again.
		var storedCoins, storedQuestions int
		if err := tx.QueryRow(ctx, `SELECT id, coins, questions, starts_at, expires_at FROM public.bank_capacity_purchases WHERE owner_id = $1 AND idempotency_key = $2`,
			owner, idempotencyKey).Scan(&id, &storedCoins, &storedQuestions, &out.StartsAt, &out.ExpiresAt); err != nil {
			return CapacityPurchase{}, err
		}
		if err := checkCapacityReplay(storedCoins, coins); err != nil {
			return CapacityPurchase{}, err
		}
		coins, questions = storedCoins, storedQuestions
		out.Replayed = true
	default:
		return CapacityPurchase{}, err
	}
	if err := tx.QueryRow(ctx, `SELECT COALESCE(sum(questions), 0)::bigint FROM public.bank_capacity_purchases
		WHERE owner_id = $1 AND expires_at > now()`, owner).
		Scan(&out.PurchasedTotal); err != nil {
		return CapacityPurchase{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return CapacityPurchase{}, err
	}
	s.Ents.Invalidate(owner)
	s.bumpOwner(owner, false)

	limit, _, err := s.Ents.Int(ctx, owner, KeyMaxActive)
	if err != nil {
		return CapacityPurchase{}, apperror.Wrap(apperror.CodeInternal, "read the new limit", err)
	}
	out.ID, out.Coins, out.Questions, out.QuestionsPerCoin, out.Limit = id, coins, questions, QuestionsPerCoin, limit
	return out, nil
}

// checkCapacityReplay refuses replaying an idempotency key with a different coin amount, matching
// the inventory and marketplace idempotency contracts.
func checkCapacityReplay(storedCoins, requestedCoins int) error {
	if storedCoins != requestedCoins {
		return invalid("idempotency_key was already used for a different coin amount")
	}
	return nil
}
