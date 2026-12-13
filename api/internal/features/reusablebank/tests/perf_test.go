//go:build perf

package tests

import (
	"context"
	"fmt"
	"math/rand/v2"
	"os"
	"slices"
	"sort"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/repository"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// QB2-B01..B03: saving 50 questions into a bank that already holds PERF_ROWS questions (spec §5.7).
// Seed first with the SQL in docs/benchmarks/question-bank-v2.md; owner id is fixed.
var perfOwner = uuid.MustParse("aaaaaaaa-0000-0000-0000-000000000001")

func percentile(d []time.Duration, p float64) time.Duration {
	s := slices.Clone(d)
	sort.Slice(s, func(i, j int) bool { return s[i] < s[j] })
	return s[int(float64(len(s)-1)*p)]
}

func TestBulkSavePreviewAtScale(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	repo := repository.NewRepository(pool)

	var rows int64
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM public.reusable_questions WHERE owner_id=$1`, perfOwner).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	t.Logf("bank size: %d questions", rows)

	// 1. One-off signature backfill (what the background job does after the migration).
	start := time.Now()
	repo.RunLSHBackfill(ctx)
	t.Logf("backfill (sign every existing question): %v", time.Since(start).Round(time.Millisecond))

	if _, err := pool.Exec(ctx, `ANALYZE public.reusable_question_signatures`); err != nil {
		t.Fatal(err)
	}
	var sigSize, tokSize string
	_ = pool.QueryRow(ctx, `SELECT pg_size_pretty(pg_total_relation_size('public.reusable_question_signatures'))`).Scan(&sigSize)
	_ = pool.QueryRow(ctx, `SELECT pg_size_pretty(pg_relation_size('public.idx_reusable_questions_search_tokens_gin'))`).Scan(&tokSize)
	t.Logf("signature table+index size: %s (existing token GIN index: %s)", sigSize, tokSize)

	// 2. Build the 50-question batch: 10 exact duplicates, 10 near duplicates, 30 new questions.
	r := rand.New(rand.NewPCG(42, 43))
	type item struct {
		text   string
		tokens []string
		kind   string
	}
	var batch []item
	sample := func(mod, n int) ([][]string, []string) {
		rs, err := pool.Query(ctx, `SELECT search_tokens, normalized_hash FROM public.reusable_questions WHERE owner_id=$1 AND number % $2 = 7 LIMIT $3`, perfOwner, mod, n)
		if err != nil {
			t.Fatal(err)
		}
		defer rs.Close()
		var out [][]string
		var hashes []string
		for rs.Next() {
			var tk []string
			var h string
			if err := rs.Scan(&tk, &h); err != nil {
				t.Fatal(err)
			}
			out = append(out, tk)
			hashes = append(hashes, h)
		}
		return out, hashes
	}
	exactTokens, exactHashes := sample(99991, 10)
	for _, tk := range exactTokens {
		batch = append(batch, item{tokens: tk, kind: "exact"})
	}
	nearTokens, _ := sample(77777, 10)
	for _, tk := range nearTokens {
		batch = append(batch, item{tokens: tk[1:], kind: "near"})
	}
	for i := 0; i < 30; i++ {
		seen := map[string]struct{}{}
		for len(seen) < 10 {
			seen[fmt.Sprintf("w%d", int(3000*r.Float64()*r.Float64()*r.Float64()))] = struct{}{}
		}
		tk := make([]string, 0, 10)
		for k := range seen {
			tk = append(tk, k)
		}
		sort.Strings(tk)
		batch = append(batch, item{tokens: tk, kind: "new"})
	}
	// Exact duplicates are found by hash of the canonical text; rebuild the text from tokens (tokens are the stems
	// the stored row was built from), then hash it the same way the service does.
	cands := make([]service.Candidate, len(batch))
	for i, b := range batch {
		text := ""
		for _, tk := range b.tokens {
			text += tk + " "
		}
		batch[i].text = text
		h := questiontext.NormalizedHash(text)
		if b.kind == "exact" {
			h = exactHashes[i]
		}
		cands[i] = service.Candidate{Ref: uuid.New(), Hash: h, Tokens: b.tokens, TokenSet: questiontext.TokenSet(b.tokens)}
	}

	// 3. Time the detector chain (2 queries: exact batch + lexical LSH batch), 30 runs.
	chain := []service.Detector{service.NewExactDetector(repo), service.NewLexicalDetector(repo)}
	var times []time.Duration
	var outcome service.DetectionOutcome
	for run := 0; run < 30; run++ {
		s := time.Now()
		outcome = service.RunDetectors(ctx, perfOwner, cands, chain)
		times = append(times, time.Since(s))
	}
	t.Logf("all runs: %v", times)
	t.Logf("preview of 50 into %d: p50=%v p95=%v max=%v", rows, percentile(times, .5), percentile(times, .95), percentile(times, 1))
	if len(outcome.Skipped) > 0 {
		t.Fatalf("%d items were not checked", len(outcome.Skipped))
	}

	// 4. Correctness against an exhaustive scan of the whole bank.
	truth := map[int]bool{}
	rs, err := pool.Query(ctx, `SELECT search_tokens FROM public.reusable_questions WHERE owner_id=$1`, perfOwner)
	if err != nil {
		t.Fatal(err)
	}
	for rs.Next() {
		var tk []string
		if err := rs.Scan(&tk); err != nil {
			t.Fatal(err)
		}
		set := questiontext.TokenSet(tk)
		for i := range cands {
			if ok, _ := questiontext.NearDuplicate(cands[i].TokenSet, set, questiontext.DefaultNearDupThreshold); ok {
				truth[i] = true
			}
		}
	}
	rs.Close()
	found, missed := 0, 0
	for i := range cands {
		_, got := outcome.ByRef[cands[i].Ref]
		if truth[i] && got {
			found++
		}
		if truth[i] && !got {
			missed++
		}
	}
	t.Logf("exhaustive scan: %d items have a duplicate in the bank; the chain flagged %d, missed %d", len(truth), found, missed)
	if missed > 0 {
		t.Fatalf("chain missed %d duplicates found by the exhaustive scan", missed)
	}
}
