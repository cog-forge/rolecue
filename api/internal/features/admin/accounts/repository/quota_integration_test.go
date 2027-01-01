//go:build integration

package repository

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestQuotaLifecycle(t *testing.T) {
	ctx := context.Background()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Fatal("missing DATABASE_URL")
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	u, a := uuid.New(), uuid.New()
	yes, no := true, false
	for id, role := range map[uuid.UUID]string{u: "recruiter", a: "admin"} {
		if _, err = pool.Exec(ctx, "INSERT INTO users(id,name,email,role,email_verified) VALUES($1,'Quota',$2,$3,true)", id, id.String()+"@example.com", role); err != nil {
			t.Fatal(err)
		}
	}
	defer func() {
		_, _ = pool.Exec(ctx, "DELETE FROM admin_audit_logs WHERE target_user_id=$1", u)
		_, _ = pool.Exec(ctx, "DELETE FROM users WHERE id=$1 OR id=$2", u, a)
	}()
	r := NewRepository(pool)
	in := domain.QuotaInput{Key: "max_active_job_postings", Value: 1001, Reason: "more positions"}
	if _, err = r.RequestQuota(ctx, u, in); err == nil {
		t.Fatal("accepted excessive value")
	}
	in.Value = 80
	for _, reason := range []string{"!!!", ".....", "12345", "abc"} {
		if _, err = r.RequestQuota(ctx, u, domain.QuotaInput{Key: in.Key, Value: 30, Reason: reason}); err == nil {
			t.Fatalf("accepted the reason %q", reason)
		}
	}
	id, err := r.RequestQuota(ctx, u, in)
	if err != nil {
		t.Fatal(err)
	}
	other, err := r.Quotas(ctx, a)
	if err != nil || len(other.Requests) != 0 {
		t.Fatal("another account can see the request", err)
	}
	if err = r.DecideQuota(ctx, a, id, domain.Decision{Approve: &yes, Value: 1001}); err == nil {
		t.Fatal("approved above ceiling")
	}
	if err = r.DecideQuota(ctx, a, id, domain.Decision{Approve: &no}); err == nil {
		t.Fatal("rejected without note")
	}
	if again, e := r.RequestQuota(ctx, u, in); e != nil || again != id {
		t.Fatal("duplicate", e)
	}
	if err = r.DecideQuota(ctx, a, id, domain.Decision{Approve: &no, Note: "need details"}); err != nil {
		t.Fatal(err)
	}
	history, err := r.Quotas(ctx, u)
	if err != nil || len(history.Requests) != 1 || history.Requests[0].Status != "rejected" || history.Requests[0].Note != "need details" {
		t.Fatal("missing rejection", err)
	}
	if err = r.DecideQuota(ctx, a, id, domain.Decision{Approve: &yes, Value: 60}); err == nil {
		t.Fatal("decided twice")
	}
	id, err = r.RequestQuota(ctx, u, in)
	if err != nil {
		t.Fatal(err)
	}
	if err = r.DecideQuota(ctx, a, id, domain.Decision{Approve: &yes, Value: 60}); err != nil {
		t.Fatal(err)
	}
	var n int
	if err = pool.QueryRow(ctx, "SELECT count(*) FROM admin_audit_logs WHERE target_user_id=$1 AND action='user_config_update' AND after_state->>'max_active_job_postings'='60'", u).Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	if _, err = pool.Exec(ctx, "UPDATE user_configs SET daily_ai_actions_limit=1 WHERE user_id=$1", u); err != nil {
		t.Fatal(err)
	}
	b := llmbudget.NewAccountBudget(pool, 200)
	if b.Consume(ctx, u) != nil || !llmbudget.IsExceeded(b.Consume(ctx, u)) {
		t.Fatal("AI override ignored")
	}
	id, err = r.RequestQuota(ctx, u, domain.QuotaInput{Key: "daily_ai_actions_limit", Value: 2, Reason: "extra call"})
	if err != nil {
		t.Fatal(err)
	}
	if err = r.DecideQuota(ctx, a, id, domain.Decision{Approve: &yes, Value: 2}); err != nil || b.Consume(ctx, u) != nil {
		t.Fatal("AI approval", err)
	}
	acc, err := r.Get(ctx, u)
	if err != nil || acc.MaxActiveJobPostingsLimit != 60 {
		t.Fatal("lost posting override", err)
	}
}

func TestQuotaMigrationRoundTrip(t *testing.T) {
	ctx := t.Context()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Fatal("missing DATABASE_URL")
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	// Run against transaction-local tables so concurrent suites can keep using public.users.
	if _, err = tx.Exec(ctx, "CREATE TEMP TABLE users(id uuid PRIMARY KEY) ON COMMIT DROP"); err != nil {
		t.Fatal(err)
	}
	for _, direction := range []string{"up", "down"} {
		sql, e := os.ReadFile("../../../../../migrations/000096_quota_requests." + direction + ".sql")
		if e != nil {
			t.Fatal(e)
		}
		if _, e = tx.Exec(ctx, strings.ReplaceAll(string(sql), "public.", "pg_temp.")); e != nil {
			t.Fatal(e)
		}
		var present bool
		if e = tx.QueryRow(ctx, "SELECT to_regclass('pg_temp.quota_one_pending') IS NOT NULL").Scan(&present); e != nil || present != (direction == "up") {
			t.Fatal(direction, e)
		}
	}
}
