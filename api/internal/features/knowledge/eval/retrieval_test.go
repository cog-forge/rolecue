//go:build integration

package eval

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
)

// TestEval_Offline runs real hybrid retrieval on the recorded vectors: an expected section of every answerable
// question must be in the top passages for at least 90% of them. It prints the best similarity per question
// kind, the input for KNOWLEDGE_MIN_SIMILARITY.
func TestEval_Offline(t *testing.T) {
	rec := loadRecorded(t)
	w, _ := newWorld(t, rec)
	found, answerable := 0, 0
	best := map[string][]float64{}
	for _, q := range loadQuestions(t) {
		hits, err := w.svc.Search(context.Background(), w.posting, q.Q, rec.Vectors[q.Q])
		if err != nil {
			t.Fatal(err)
		}
		best[q.Kind] = append(best[q.Kind], domain.BestSimilarity(hits))
		if q.Kind != "answerable" {
			continue
		}
		answerable++
		ok := false
		for _, s := range w.hitSections(hits) {
			ok = ok || contains(q.ExpectSections, s)
		}
		if ok {
			found++
		} else {
			t.Logf("expected section missing from the top %d: %q", domain.TopPassages, q.Q)
		}
	}
	recall := float64(found) / float64(answerable)
	t.Logf("recall@%d = %d/%d = %.2f", domain.TopPassages, found, answerable, recall)
	for kind, values := range best {
		lo, hi := 1.0, 0.0
		for _, v := range values {
			lo, hi = min(lo, v), max(hi, v)
		}
		t.Logf("best similarity, %-12s n=%2d min=%.3f max=%.3f", kind, len(values), lo, hi)
	}
	if recall < 0.9 {
		t.Fatalf("recall@%d = %.2f, below 0.90: the reranker comes in (spec: Approach)", domain.TopPassages, recall)
	}
}
