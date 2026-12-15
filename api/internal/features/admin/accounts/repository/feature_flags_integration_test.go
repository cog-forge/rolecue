//go:build integration

package repository_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func seedAccount(t *testing.T, ctx context.Context, pool *pgxpool.Pool, role string) uuid.UUID {
	t.Helper()
	id := uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO public.users (id, email, name, role, email_verified) VALUES ($1,$2,'T',$3,true)`,
		id, fmt.Sprintf("acc-%s@test.local", id.String()[:8]), role); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM public.users WHERE id=$1`, id) })
	return id
}

// A recruiter's question-bank list settings and pinned filter fields live in user_configs.feature_flags as
// objects and arrays. The admin Accounts page used to read that column as map[string]bool and answered 500.
func TestAccountsSurviveQuestionBankPrefsInFeatureFlags(t *testing.T) {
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
	repo := repository.NewRepository(pool)

	admin := seedAccount(t, ctx, pool, "admin")
	recruiter := seedAccount(t, ctx, pool, "recruiter")
	if _, err := pool.Exec(ctx, `INSERT INTO public.user_configs (user_id, feature_flags) VALUES ($1,
		'{"bank_prefs":{"view":{"page_size":10}},"bank_pinned_fields":["status","labels"]}'::jsonb)`, recruiter); err != nil {
		t.Fatal(err)
	}

	got, err := repo.Get(ctx, recruiter)
	if err != nil {
		t.Fatalf("Get must not fail on question-bank prefs in feature_flags: %v", err)
	}
	if len(got.FeatureFlags) != 0 || got.HasCustomConfig {
		t.Errorf("prefs are not admin flags or a custom config: flags=%v custom=%v", got.FeatureFlags, got.HasCustomConfig)
	}
	list, err := repo.List(ctx, domain.ListFilter{Search: "acc-" + recruiter.String()[:8], Limit: 10})
	if err != nil || list.Total != 1 {
		t.Fatalf("List must not fail: %v %+v", err, list)
	}

	// An admin saving boolean flags keeps the recruiter's own prefs and pins.
	updated, err := repo.UpdateUserConfig(ctx, admin, recruiter, domain.UserConfigRequest{
		FeatureFlags: map[string]bool{"beta": true},
		Reason:       "test",
	})
	if err != nil {
		t.Fatalf("UpdateUserConfig: %v", err)
	}
	if !updated.FeatureFlags["beta"] || !updated.HasCustomConfig {
		t.Errorf("flag not saved: %+v", updated.FeatureFlags)
	}
	var raw []byte
	if err := pool.QueryRow(ctx, `SELECT feature_flags FROM public.user_configs WHERE user_id=$1`, recruiter).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var flags map[string]json.RawMessage
	if err := json.Unmarshal(raw, &flags); err != nil {
		t.Fatal(err)
	}
	if _, ok := flags["bank_prefs"]; !ok {
		t.Errorf("admin save wiped bank_prefs: %s", raw)
	}
	if _, ok := flags["bank_pinned_fields"]; !ok {
		t.Errorf("admin save wiped bank_pinned_fields: %s", raw)
	}
}
