//go:build integration

package tests

import (
	"context"
	"errors"
	"fmt"
	accountdomain "github.com/cog-forge/rolecue/api/internal/features/account/domain"
	"net/http"
	"os"
	"sync"
	"testing"
	"time"

	accountrepo "github.com/cog-forge/rolecue/api/internal/features/account/repository"
	accountsvc "github.com/cog-forge/rolecue/api/internal/features/account/service"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/repository"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func openPool(t *testing.T) (context.Context, *pgxpool.Pool) {
	t.Helper()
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
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("database not reachable: %v", err)
	}
	return ctx, pool
}

type noopStore struct{}

func (noopStore) Delete(context.Context, string) error { return nil }
func (noopStore) PresignGetWithOverrides(_ context.Context, key string, ttl time.Duration, _ storage.GetOverrides) (storage.SignedRequest, error) {
	return storage.SignedRequest{URL: "https://store.test/" + key, Method: "GET", ExpiresAt: time.Now().Add(ttl)}, nil
}

func seedUser(t *testing.T, ctx context.Context, pool *pgxpool.Pool, role string) uuid.UUID {
	t.Helper()
	id := uuid.New()
	email := fmt.Sprintf("reusablebank-%s@test.local", id.String()[:8])
	_, err := pool.Exec(ctx,
		`INSERT INTO public.users (id, email, name, role, email_verified) VALUES ($1, $2, 'Test User', $3, true)`,
		id, email, role,
	)
	if err != nil {
		t.Fatalf("seed user: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM public.users WHERE id = $1`, id)
	})
	return id
}

func seedRecruiterRubric(t *testing.T, ctx context.Context, pool *pgxpool.Pool, ownerID uuid.UUID) (uuid.UUID, uuid.UUID) {
	t.Helper()
	var metricID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM public.metrics ORDER BY name LIMIT 1`).Scan(&metricID); err != nil {
		t.Fatalf("read metric: %v", err)
	}
	var rubricID uuid.UUID
	err := pool.QueryRow(ctx,
		`INSERT INTO public.rubrics (name, description, question_type, scope, owner_id, is_active)
		 VALUES ('Test Rubric', 'Desc', 'technical', 'recruiter', $1, true) RETURNING id`,
		ownerID,
	).Scan(&rubricID)
	if err != nil {
		t.Fatalf("seed rubric: %v", err)
	}
	_, err = pool.Exec(ctx,
		`INSERT INTO public.rubric_criteria (rubric_id, metric_id, name, max_points, scoring_guide, position)
		 VALUES ($1, $2, 'Accuracy', 5, '0: none 5: exact', 1)`,
		rubricID, metricID,
	)
	if err != nil {
		t.Fatalf("seed criterion: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM public.rubrics WHERE id = $1`, rubricID)
	})
	return rubricID, metricID
}

func strPtr(s string) *string { return &s }
func boolPtr(b bool) *bool    { return &b }

func TestReusableBankCRUDDedupAndLifecycle(t *testing.T) {
	ctx, pool := openPool(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	otherOwner := seedUser(t, ctx, pool, "recruiter")
	rubricID, metricID := seedRecruiterRubric(t, ctx, pool, owner)

	repo := repository.NewRepository(pool)
	svc := service.NewService(repo)

	// 1. Direct create with tags, rubric, and reference answer.
	q1, err := svc.Create(ctx, owner, "recruiter", domain.CreateInput{
		Content:        "How do goroutines and channels handle cancellation in Go?",
		Tags:           []string{"Go", "Concurrency"},
		RubricID:       &rubricID,
		ExpectedAnswer: strPtr("Propagate context.Context and select on ctx.Done()."),
	})
	if err != nil {
		t.Fatalf("create q1: %v", err)
	}
	if !q1.ReadyForImport || q1.RubricNeedsUpdate || q1.AnswerMissing {
		t.Fatalf("expected q1 ready_for_import, got %+v", q1)
	}

	// 2. Exact active duplicate returns 409 with error.details.existing.
	_, err = svc.Create(ctx, owner, "recruiter", domain.CreateInput{
		Content: `"how do goroutines and channels handle cancellation in go!"`,
	})
	if !apperror.IsCode(err, apperror.CodeQuestionBankDuplicateActive) {
		t.Fatalf("expected QUESTION_BANK_DUPLICATE_ACTIVE, got %v", err)
	}
	var appErr *apperror.AppError
	if !errors.As(err, &appErr) {
		t.Fatal("expected AppError")
	}
	details, ok := appErr.Details.(domain.DuplicateConflictDetails)
	if !ok || details.Existing.ID != q1.ID || details.SimilarityScore != 1.0 {
		t.Fatalf("unexpected duplicate details: %#v", appErr.Details)
	}

	// 3. Near duplicate blocked unless allow_similar=true.
	_, err = svc.Create(ctx, owner, "recruiter", domain.CreateInput{
		Content: "How do goroutines and channels handle cancellation in Go services?",
	})
	if !apperror.IsCode(err, apperror.CodeQuestionBankSimilarFound) {
		t.Fatalf("expected QUESTION_BANK_SIMILAR_FOUND, got %v", err)
	}
	q2, err := svc.Create(ctx, owner, "recruiter", domain.CreateInput{
		Content:      "How do goroutines and channels handle cancellation in Go services?",
		AllowSimilar: true,
	})
	if err != nil {
		t.Fatalf("create q2 with allow_similar: %v", err)
	}
	if q2.ReadyForImport || !q2.RubricNeedsUpdate || !q2.AnswerMissing {
		t.Fatalf("expected q2 needs attention, got %+v", q2)
	}

	// 4. Isolation: another recruiter cannot see or edit owner's items.
	listOther, err := svc.List(ctx, otherOwner, "recruiter", domain.ListQuery{})
	if err != nil || len(listOther.Items) != 0 {
		t.Fatalf("expected 0 items for otherOwner, got %d err=%v", len(listOther.Items), err)
	}

	// 5. Metric OR filter + tags AND filter + summary counts.
	listByMetric, err := svc.List(ctx, owner, "recruiter", domain.ListQuery{
		MetricIDs: []uuid.UUID{metricID},
		Tags:      []string{"go", "concurrency"},
		ReadyOnly: true,
	})
	if err != nil {
		t.Fatalf("list by metric: %v", err)
	}
	if len(listByMetric.Items) != 1 || listByMetric.Items[0].ID != q1.ID {
		t.Fatalf("expected only q1, got %+v", listByMetric.Items)
	}
	if listByMetric.Summary.ActiveCount != 2 || listByMetric.Summary.NeedsAttentionCount != 1 {
		t.Fatalf("unexpected summary: %+v", listByMetric.Summary)
	}

	// 6. Rubric hard-delete triggers ON DELETE SET NULL without FK error -> q1 now needs attention.
	if _, err := pool.Exec(ctx, `DELETE FROM public.rubrics WHERE id = $1`, rubricID); err != nil {
		t.Fatalf("hard delete rubric: %v", err)
	}
	listNeeds, err := svc.List(ctx, owner, "recruiter", domain.ListQuery{Status: domain.StatusNeedsAttention})
	if err != nil || len(listNeeds.Items) != 2 {
		t.Fatalf("expected 2 needs_attention items after rubric delete, got %d err=%v", len(listNeeds.Items), err)
	}

	// 7. Archive, idempotent re-archive, archived-edit 409, permanent delete, and active-delete 409.
	if err := svc.Delete(ctx, owner, "recruiter", q2.ID); !apperror.IsCode(err, apperror.CodeQuestionBankNotArchived) {
		t.Fatalf("expected QUESTION_BANK_NOT_ARCHIVED, got %v", err)
	}
	archived, err := svc.Update(ctx, owner, "recruiter", q2.ID, domain.UpdatePatch{
		ExpectedUpdatedAt: q2.UpdatedAt,
		IsActive:          boolPtr(false),
	})
	if err != nil || archived.IsActive {
		t.Fatalf("archive q2 failed: %+v err=%v", archived, err)
	}
	// Idempotent archive keeps updated_at identical.
	reArchived, err := svc.Update(ctx, owner, "recruiter", q2.ID, domain.UpdatePatch{
		ExpectedUpdatedAt: archived.UpdatedAt,
		IsActive:          boolPtr(false),
	})
	if err != nil || !reArchived.UpdatedAt.Equal(archived.UpdatedAt) {
		t.Fatalf("expected idempotent archive no-op, got %v vs %v err=%v", reArchived.UpdatedAt, archived.UpdatedAt, err)
	}
	// Editing content while archived returns 409 QUESTION_BANK_ARCHIVED.
	_, err = svc.Update(ctx, owner, "recruiter", q2.ID, domain.UpdatePatch{
		ExpectedUpdatedAt: archived.UpdatedAt,
		Content:           strPtr("Edited archived question"),
	})
	if !apperror.IsCode(err, apperror.CodeQuestionBankArchived) {
		t.Fatalf("expected QUESTION_BANK_ARCHIVED, got %v", err)
	}
	// Stale token returns 409 QUESTION_BANK_STALE.
	_, err = svc.Update(ctx, owner, "recruiter", q2.ID, domain.UpdatePatch{
		ExpectedUpdatedAt: q2.UpdatedAt,
		IsActive:          boolPtr(true),
	})
	if !apperror.IsCode(err, apperror.CodeQuestionBankStale) {
		t.Fatalf("expected QUESTION_BANK_STALE, got %v", err)
	}
	if err := svc.Delete(ctx, owner, "recruiter", q2.ID); err != nil {
		t.Fatalf("delete archived q2: %v", err)
	}

	// 8. GDPR export includes recruiter question_bank, and DELETE /account erases all rows cleanly.
	accSvc := accountsvc.NewService(accountrepo.NewRepository(pool), noopStore{}, nil, recentSignIn{})
	exported, err := accSvc.Export(ctx, authdomain.User{ID: owner, Role: "recruiter"})
	if err != nil {
		t.Fatalf("account export: %v", err)
	}
	if len(exported.QuestionBank) != 1 || exported.QuestionBank[0].ID != q1.ID {
		t.Fatalf("expected 1 exported bank question, got %+v", exported.QuestionBank)
	}
	if err := accSvc.Erase(ctx, authdomain.User{ID: owner, Email: "unused", Role: "recruiter"}, accountdomain.ErasureRequest{Confirm: "DELETE", ForfeitBalance: true}, nil); err != nil {
		t.Fatalf("account erase: %v", err)
	}
	var remaining int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM public.reusable_questions WHERE owner_id = $1`, owner).Scan(&remaining); err != nil {
		t.Fatalf("count remaining: %v", err)
	}
	if remaining != 0 {
		t.Fatalf("expected 0 reusable questions after account erasure, got %d", remaining)
	}
}

func TestReusableBankConcurrentCapacityLimit(t *testing.T) {
	ctx, pool := openPool(t)
	owner := seedUser(t, ctx, pool, "recruiter")

	// Seed active questions directly so only 1 slot of the default capacity remains.
	seeded := bizsettings.DefaultReusableQuestionBankLimit - 1
	_, err := pool.Exec(ctx, `
		INSERT INTO public.reusable_questions (owner_id, content, normalized_hash, search_tokens)
		SELECT $1::uuid, 'Seed question #' || i, md5($1::uuid::text || ':' || i) || md5('pad:' || i), ARRAY['seed']
		FROM generate_series(1, $2::int) AS i
	`, owner, seeded)
	if err != nil {
		t.Fatalf("seed %d questions: %v", seeded, err)
	}

	svc := service.NewService(repository.NewRepository(pool))
	const workers = 5
	var wg sync.WaitGroup
	results := make(chan error, workers)
	for i := range workers {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			_, createErr := svc.Create(ctx, owner, "recruiter", domain.CreateInput{
				Content:      fmt.Sprintf("Concurrent final slot question %d with unique token_%d", idx, idx),
				AllowSimilar: true,
			})
			results <- createErr
		}(i)
	}
	wg.Wait()
	close(results)

	succeeded := 0
	capReached := 0
	for err := range results {
		if err == nil {
			succeeded++
		} else if apperror.IsCode(err, apperror.CodeQuestionBankCapacityReached) {
			capReached++
		} else {
			t.Fatalf("unexpected error in concurrent capacity test: %v", err)
		}
	}
	if succeeded != 1 || capReached != workers-1 {
		t.Fatalf("expected exactly 1 success and %d capacity refusals, got succeeded=%d capReached=%d", workers-1, succeeded, capReached)
	}
}

// QB2-I01: the batched exact and lexical queries return per-item results in one round trip each.
func TestReusableBankBatchedDuplicateQueries(t *testing.T) {
	ctx, pool := openPool(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	other := seedUser(t, ctx, pool, "recruiter")
	repo := repository.NewRepository(pool)
	svc := service.NewService(repo)

	goQ, err := svc.Create(ctx, owner, "recruiter", domain.CreateInput{Content: "How would you detect a goroutine leak in a Go service?"})
	if err != nil {
		t.Fatalf("create go question: %v", err)
	}
	if _, err := svc.Create(ctx, owner, "recruiter", domain.CreateInput{Content: "Explain database transaction isolation levels"}); err != nil {
		t.Fatalf("create db question: %v", err)
	}
	// Same text under another owner must never leak across tenants.
	if _, err := svc.Create(ctx, other, "recruiter", domain.CreateInput{Content: "Describe kubernetes pod scheduling"}); err != nil {
		t.Fatalf("create other-owner question: %v", err)
	}

	hash := questiontext.NormalizedHash("how would you detect a goroutine leak in a go service")
	exact, err := repo.FindExactActiveBatch(ctx, owner, []string{hash, "no-such-hash"})
	if err != nil {
		t.Fatalf("exact batch: %v", err)
	}
	if got, ok := exact[hash]; !ok || got.ID != goQ.ID || len(exact) != 1 {
		t.Fatalf("expected exactly the go question, got %+v", exact)
	}

	sets := [][]string{
		questiontext.SortedTokens("How do you find a goroutine leak in a Go service?"),
		questiontext.SortedTokens("Explain transaction isolation in databases"),
		questiontext.SortedTokens("Describe kubernetes pod scheduling"), // only exists for the other owner
		{},
	}
	near, err := repo.FindNearDuplicateCandidatesBatch(ctx, owner, sets)
	if err != nil {
		t.Fatalf("near batch: %v", err)
	}
	if len(near) != len(sets) {
		t.Fatalf("want one result slot per item, got %d", len(near))
	}
	if len(near[0]) == 0 || near[0][0].Existing.ID != goQ.ID {
		t.Fatalf("item 0 should find the go question first, got %+v", near[0])
	}
	if len(near[1]) == 0 {
		t.Fatalf("item 1 should find the database question")
	}
	if len(near[2]) != 0 || len(near[3]) != 0 {
		t.Fatalf("cross-owner or empty token set must return nothing, got %d / %d", len(near[2]), len(near[3]))
	}
}

// QB2-I11: the LSH lexical lookup signs pending questions on demand, finds near duplicates, never crosses owners,
// and re-signs a question after its text changes.
func TestReusableBankLSHLookup(t *testing.T) {
	ctx, pool := openPool(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	other := seedUser(t, ctx, pool, "recruiter")
	repo := repository.NewRepository(pool)
	svc := service.NewService(repo)

	text := "How would you detect a goroutine leak in a production Go service?"
	q, err := svc.Create(ctx, owner, "recruiter", domain.CreateInput{Content: text})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(ctx, other, "recruiter", domain.CreateInput{Content: text, AllowSimilar: true}); err != nil {
		t.Fatal(err)
	}

	sets := [][]string{
		questiontext.SortedTokens("How do you detect a goroutine leak in a production Go service?"),
		questiontext.SortedTokens("Explain kubernetes pod scheduling in detail please"),
		questiontext.SortedTokens("Go"),
	}
	got, err := repo.FindLexicalCandidates(ctx, owner, sets)
	if err != nil {
		t.Fatalf("lsh lookup: %v", err)
	}
	if len(got[0]) != 1 || got[0][0].Existing.ID != q.ID {
		t.Fatalf("near duplicate must be a candidate, and only the owner's: %+v", got[0])
	}
	if len(got[1]) != 0 {
		t.Fatalf("unrelated text must have no candidates, got %d", len(got[1]))
	}

	var queued, signed int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM public.reusable_question_sign_queue WHERE owner_id=$1`, owner).Scan(&queued)
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM public.reusable_question_signatures WHERE owner_id=$1`, owner).Scan(&signed)
	if queued != 0 || signed != 1 {
		t.Fatalf("question must be signed on demand: queued=%d signed=%d", queued, signed)
	}

	// Editing the text invalidates the signature; the next lookup signs it again and finds the new wording.
	cur, _ := svc.Create(ctx, owner, "recruiter", domain.CreateInput{Content: "Describe zero downtime database migrations for a busy payments service"})
	if _, err := repo.FindLexicalCandidates(ctx, owner, sets[:1]); err != nil {
		t.Fatal(err)
	}
	newText := "Describe how you would roll out zero downtime schema migrations for a payments database"
	if _, err := svc.Update(ctx, owner, "recruiter", cur.ID, domain.UpdatePatch{ExpectedUpdatedAt: cur.UpdatedAt, Content: &newText}); err != nil {
		t.Fatal(err)
	}
	got, err = repo.FindLexicalCandidates(ctx, owner, [][]string{questiontext.SortedTokens("Describe how you would roll out zero downtime schema migrations for a payments database now")})
	if err != nil || len(got[0]) != 1 || got[0][0].Existing.ID != cur.ID {
		t.Fatalf("edited question must be found by its new text: %v %+v", err, got[0])
	}
}

// recentSignIn stands in for the auth service: the session was just created.
type recentSignIn struct{}

func (recentSignIn) VerifyPassword(context.Context, *http.Request, string) error { return nil }
func (recentSignIn) VerifyTOTP(context.Context, *http.Request, string) error     { return nil }
func (recentSignIn) SessionStartedAt(context.Context, *http.Request) (time.Time, error) {
	return time.Now(), nil
}
