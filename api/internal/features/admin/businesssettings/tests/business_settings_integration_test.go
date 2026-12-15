//go:build integration

// Package tests: the Admin business settings against a real Postgres. The repository and the service run
// unmodified. The settings table is global, so every test holds a database-wide advisory lock, removes exactly
// the versions it saved and leaves the table as it found it.
package tests

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/repository"
	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// businessSettingsTestLock is the advisory lock key every business settings integration test holds.
const businessSettingsTestLock = 4276040

type env struct {
	ctx   context.Context
	pool  *pgxpool.Pool
	admin uuid.UUID
	repo  *repository.Repository
	svc   *service.Service
}

func defaults() bizsettings.Values {
	return bizsettings.Values{
		PracticePriceCoins: 5, InventorySlotPriceCoins: 1, InterviewSlotPriceCoins: 1,
		MarketplaceMinPriceCoins: 1, MarketplaceMaxPriceCoins: 1_000_000,
		CoreQuestions: 8, FollowUpsPerQuestion: 1, QuestionBankSize: 50, MinQuestionsPerTopic: 5,
		AbandonedSessionMinutes: 15, StaleRecordingGraceMinutes: 5,
		ReusableQuestionBankLimit: 100, MaxActiveJobPostings: 20, DailyAIActionsLimit: 100,
	}
}

func newEnv(t *testing.T) *env {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set (load ../.env)")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("database not reachable: %v", err)
	}
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, int64(businessSettingsTestLock)); err != nil {
		t.Fatal(err)
	}
	e := &env{ctx: ctx, pool: pool, admin: uuid.New(), repo: repository.NewRepository(pool)}
	e.svc, err = service.New(e.repo, defaults(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO public.users (id, name, email, role, email_verified) VALUES ($1, 'Settings Admin', $2, 'admin', true)`,
		e.admin, fmt.Sprintf("business-settings-%s@example.test", e.admin)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		bg := context.Background()
		if _, err := pool.Exec(bg, `DELETE FROM public.business_settings WHERE updated_by = $1`, e.admin); err != nil {
			t.Errorf("cleanup settings: %v", err)
		}
		_, _ = pool.Exec(bg, `DELETE FROM public.users WHERE id = $1`, e.admin)
		_, _ = conn.Exec(bg, `SELECT pg_advisory_unlock($1)`, int64(businessSettingsTestLock))
		conn.Release()
	})
	return e
}

func (e *env) currentVersion(t *testing.T) int32 {
	t.Helper()
	got, err := e.svc.Get(e.ctx, "admin")
	if err != nil {
		t.Fatal(err)
	}
	return got.Version
}

func TestNothingSavedServesTheDefaultsAtVersionZero(t *testing.T) {
	e := newEnv(t)
	if e.currentVersion(t) != 0 {
		t.Skip("the table already holds settings from another source")
	}
	got, err := e.svc.Get(e.ctx, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if got.Values != defaults() || got.UpdatedAt != nil {
		t.Fatalf("unexpected: %+v", got)
	}
	if _, found, err := e.repo.Current(e.ctx); err != nil || found {
		t.Fatalf("Current found=%v err=%v", found, err)
	}
}

func TestSaveRoundTripsEveryValueAndRecordsTheAuthor(t *testing.T) {
	e := newEnv(t)
	base := e.currentVersion(t)
	v := bizsettings.Values{
		PracticePriceCoins: 6, InventorySlotPriceCoins: 2, InterviewSlotPriceCoins: 3,
		MarketplaceMinPriceCoins: 10, MarketplaceMaxPriceCoins: 900,
		CoreQuestions: 4, FollowUpsPerQuestion: 1, QuestionBankSize: 30, MinQuestionsPerTopic: 6,
		AbandonedSessionMinutes: 20, StaleRecordingGraceMinutes: 7,
		ReusableQuestionBankLimit: 100, MaxActiveJobPostings: 20, DailyAIActionsLimit: 100,
		// The early stop switch round-trips off (KAN-392); it defaults to on.
		AdaptiveInterview: false,
		// Voice interruption round-trips on (KAN-419); it defaults to off.
		VoiceInterrupt: true,
	}
	saved, err := e.svc.Save(e.ctx, e.admin, "admin", base, v)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Version != base+1 || saved.UpdatedByName != "Settings Admin" || saved.UpdatedAt == nil {
		t.Fatalf("saved = %+v", saved)
	}
	loaded, found, err := e.repo.Load(e.ctx)
	if err != nil || !found || loaded != v {
		t.Fatalf("Load = %+v found=%v err=%v", loaded, found, err)
	}
}

func TestStaleVersionConflictsAndWritesNothing(t *testing.T) {
	e := newEnv(t)
	base := e.currentVersion(t)
	if _, err := e.svc.Save(e.ctx, e.admin, "admin", base, defaults()); err != nil {
		t.Fatal(err)
	}
	_, err := e.svc.Save(e.ctx, e.admin, "admin", base, defaults())
	var app *apperror.AppError
	if !errors.As(err, &app) || app.Code != apperror.CodeBusinessSettingsVersionConflict {
		t.Fatalf("want a version conflict, got %v", err)
	}
	if got := e.currentVersion(t); got != base+1 {
		t.Fatalf("version = %d, want %d", got, base+1)
	}
}

func TestConcurrentSavesOfTheSameVersionHaveExactlyOneWinner(t *testing.T) {
	e := newEnv(t)
	base := e.currentVersion(t)
	const writers = 8
	var wg sync.WaitGroup
	results := make(chan error, writers)
	for i := 0; i < writers; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			v := defaults()
			v.PracticePriceCoins = int32(10 + i)
			_, err := e.svc.Save(e.ctx, e.admin, "admin", base, v)
			results <- err
		}(i)
	}
	wg.Wait()
	close(results)
	wins, conflicts := 0, 0
	for err := range results {
		var app *apperror.AppError
		switch {
		case err == nil:
			wins++
		case errors.As(err, &app) && app.Code == apperror.CodeBusinessSettingsVersionConflict:
			conflicts++
		default:
			t.Fatalf("unexpected error: %v", err)
		}
	}
	if wins != 1 || conflicts != writers-1 {
		t.Fatalf("wins=%d conflicts=%d", wins, conflicts)
	}
}

// The database repeats the bounds, so a value that bypasses the service can still never be stored.
func TestTheDatabaseRefusesOutOfBoundValues(t *testing.T) {
	e := newEnv(t)
	base := e.currentVersion(t)
	cases := map[string]string{
		"free-core-questions":  `core_questions = 99`,
		"zero-core-questions":  `core_questions = 0`,
		"price-over-cap":       `practice_price_coins = 1001`,
		"negative-price":       `practice_price_coins = -1`,
		"free-inventory-slot":  `inventory_slot_price_coins = 0`,
		"free-interview-slot":  `interview_slot_price_coins = 0`,
		"min-above-max":        `marketplace_min_price_coins = 500, marketplace_max_price_coins = 400`,
		"zero-marketplace-min": `marketplace_min_price_coins = 0`,
		"bank-too-small":       `question_bank_size = 4`,
		"topic-below-window":   `min_questions_per_topic = 4`,
		"abandon-zero":         `abandoned_session_minutes = 0`,
		"grace-too-long":       `stale_recording_grace_minutes = 61`,
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			tx, err := e.pool.Begin(e.ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = tx.Rollback(context.Background()) }()
			// Insert a valid row, then break it with an UPDATE so the CHECK constraint is what answers.
			if _, err := tx.Exec(e.ctx, `INSERT INTO public.business_settings
				(version, practice_price_coins, inventory_slot_price_coins, interview_slot_price_coins, marketplace_min_price_coins,
				 marketplace_max_price_coins, core_questions, follow_ups_per_question, question_bank_size, min_questions_per_topic,
				 abandoned_session_minutes, stale_recording_grace_minutes, updated_by)
				VALUES ($1, 5, 1, 1, 1, 1000000, 8, 1, 50, 5, 15, 5, $2)`, base+1000, e.admin); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(e.ctx, `UPDATE public.business_settings SET `+change+` WHERE version = $1`, base+1000); err == nil {
				t.Fatalf("%s must be refused", change)
			}
		})
	}
}

func TestInterviewSlotPriceColumnAcceptsOnlyBoundedValues(t *testing.T) {
	e := newEnv(t)
	var exists bool
	if err := e.pool.QueryRow(e.ctx, `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'job_postings' AND column_name = 'interview_slot_price')`).Scan(&exists); err != nil || !exists {
		t.Fatalf("job_postings.interview_slot_price missing (err=%v)", err)
	}
	tx, err := e.pool.Begin(e.ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	// The probed posting is this transaction's own: other packages' tests create and delete postings in
	// the same database, and updating a row that vanished refuses nothing.
	recruiter, jd, id := uuid.New(), uuid.New(), uuid.New()
	for _, seed := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO public.users (id, name, email, role, email_verified) VALUES ($1, 'Price Probe', $2, 'recruiter', true)`, []any{recruiter, fmt.Sprintf("price-probe-%s@example.test", recruiter)}},
		{`INSERT INTO public.job_descriptions (id, content_path) VALUES ($1, 'price-probe')`, []any{jd}},
		{`INSERT INTO public.job_postings (id, jd_id, recruiter_id, title) VALUES ($1, $2, $3, 'Price probe')`, []any{id, jd, recruiter}},
	} {
		if _, err := tx.Exec(e.ctx, seed.sql, seed.args...); err != nil {
			t.Fatal(err)
		}
	}
	_, err = tx.Exec(e.ctx, `UPDATE public.job_postings SET interview_slot_price = 1001 WHERE id = $1`, id)
	var refused *pgconn.PgError
	if !errors.As(err, &refused) || refused.ConstraintName != "job_postings_interview_slot_price_check" {
		t.Fatalf("a price above 1000 must be refused by its check, got %v", err)
	}
}
