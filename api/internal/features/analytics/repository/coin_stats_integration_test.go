//go:build integration

package repository_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// A deposit is a successful PayOS top-up and a spend is coins paid to the system. Refunds, Admin adjustments
// and Marketplace trades are neither, whichever side of them the user is on.
func TestCoinStatsCountOnlyTopUpsAndPlatformSpend(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	user, other := uuid.New(), uuid.New()
	t.Cleanup(func() {
		for _, sql := range []string{
			`DELETE FROM public.transactions WHERE "from" = ANY($1::text[]) OR "to" = ANY($1::text[])`,
			`DELETE FROM public.ai_usage_calls WHERE billed_user_id = ANY($1::text[]::uuid[])`,
			`DELETE FROM public.user_configs WHERE user_id = ANY($1::text[]::uuid[])`,
			`DELETE FROM public.users WHERE id = ANY($1::text[]::uuid[])`,
		} {
			if _, err := pool.Exec(context.Background(), sql, []string{user.String(), other.String()}); err != nil {
				t.Errorf("clean up: %v", err)
			}
		}
	})
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("seed %q: %v", sql, err)
		}
	}
	for _, id := range []uuid.UUID{user, other} {
		exec(`INSERT INTO public.users (id, name, email, role, email_verified) VALUES ($1, 'Coins', $2, 'candidate', true)`, id, id.String()+"@example.test")
	}
	// No other test uses the scholarship tier, so its totals are these two accounts.
	exec(`INSERT INTO public.user_configs (user_id, plan_tier) VALUES ($1, 'scholarship'), ($2, 'scholarship')`, user, other)
	// Expensive enough to head the list of inefficient accounts, which puts the ones that spent nothing first.
	exec(`INSERT INTO public.ai_usage_calls (id, operation_id, task, provider, model, status, sent_at, cost_usd, billed_user_id)
		VALUES (gen_random_uuid(), gen_random_uuid(), 'test', 'test', 'test', 'succeeded', now(), 1000000, $1)`, other)

	me, them := user.String(), other.String()
	row := func(from, to string, amount int, currency, status string, order, key any) {
		t.Helper()
		exec(`INSERT INTO public.transactions ("from", "to", amount, currency, description, status, payos_order_code, idempotency_key)
			VALUES ($1, $2, $3, $4, 'row', $5, $6, $7)`, from, to, amount, currency, status, order, key)
	}
	order := func() string { return "cs-" + uuid.NewString() }
	row("system", me, 100, "VND", "success", order(), nil) // a deposit
	row("system", me, 40, "COIN", "success", order(), nil) // a deposit once top-ups stop being stored as VND
	row("system", me, 500, "VND", "pending", order(), nil)
	row("system", me, 7, "COIN", "success", nil, nil) // a refund
	row("system", me, 11, "COIN", "success", "", "adj1:"+me+":credit")
	row(them, me, 13, "COIN", "success", nil, "mkt1:sale-"+me)
	row(me, "system", 5, "COIN", "success", nil, nil)                  // a spend without a key
	row(me, "system", 3, "COIN", "success", nil, "slots-"+me)          // a spend with a key
	row(me, "system", 17, "COIN", "success", nil, "adj1:"+me+":debit") // an Admin debit
	row(me, them, 19, "COIN", "success", nil, "mkt1:buy-"+me)          // a Marketplace purchase

	repo := repository.NewRepository(pool)
	stats, err := repo.AdminAICostStats(ctx, user, 30)
	if err != nil {
		t.Fatal(err)
	}
	if stats.CoinsDeposited != 140 || stats.CoinsSpent != 8 {
		t.Errorf("admin stats: deposited %d, spent %d, want 140 and 8", stats.CoinsDeposited, stats.CoinsSpent)
	}
	window := domain.UsageWindow{From: time.Now().Add(-time.Hour), To: time.Now().Add(time.Hour)}
	candidate, err := repo.CandidateUsageStats(ctx, user, window)
	if err != nil {
		t.Fatal(err)
	}
	if candidate.CoinsSpentInWindow != 8 {
		t.Errorf("candidate usage: spent %d, want 8", candidate.CoinsSpentInWindow)
	}
	recruiter, err := repo.RecruiterUsageStats(ctx, user, window)
	if err != nil {
		t.Fatal(err)
	}
	if recruiter.CoinsSpentInWindow != 8 {
		t.Errorf("recruiter usage: spent %d, want 8", recruiter.CoinsSpentInWindow)
	}

	economics, err := repo.AdminUnitEconomicsData(ctx, 30)
	if err != nil {
		t.Fatal(err)
	}
	var tierSpent int64
	for _, tier := range economics.ByPlanTier {
		if tier.PlanTier == "scholarship" {
			tierSpent += tier.CoinsSpent
		}
	}
	if tierSpent != 8 {
		t.Errorf("plan tier economics: spent %d, want 8", tierSpent)
	}
	// The other account only traded on the Marketplace: it spent nothing on the platform.
	if len(economics.TopInefficient) == 0 || economics.TopInefficient[0].UserID != other || economics.TopInefficient[0].CoinsSpent != 0 {
		t.Errorf("inefficient accounts = %+v, want %s first with no spend", economics.TopInefficient, other)
	}
}
