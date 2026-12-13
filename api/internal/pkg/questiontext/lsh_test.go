package questiontext

import (
	"fmt"
	"math/rand/v2"
	"testing"

	"github.com/google/uuid"
)

func overlaps(a, b []int64) bool {
	set := map[int64]struct{}{}
	for _, v := range a {
		set[v] = struct{}{}
	}
	for _, v := range b {
		if _, ok := set[v]; ok {
			return true
		}
	}
	return false
}

func randomTokens(r *rand.Rand, n int) []string {
	seen := map[string]struct{}{}
	out := make([]string, 0, n)
	for len(out) < n {
		t := fmt.Sprintf("w%d", int(3000*r.Float64()*r.Float64()*r.Float64()))
		if _, dup := seen[t]; !dup {
			seen[t] = struct{}{}
			out = append(out, t)
		}
	}
	return out
}

func TestLSHBucketsDeterministicAndOwnerScoped(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	tokens := []string{"goroutine", "leak", "detect", "service"}
	first, again := LSHBuckets(a, tokens), LSHBuckets(a, tokens)
	if len(first) != LSHBands {
		t.Fatalf("want %d buckets, got %d", LSHBands, len(first))
	}
	for i := range first {
		if first[i] != again[i] {
			t.Fatalf("buckets must be deterministic")
		}
	}
	if overlaps(first, LSHBuckets(b, tokens)) {
		t.Fatalf("different owners must never share a bucket")
	}
	if LSHBuckets(a, []string{"one", "two"}) != nil {
		t.Fatalf("short sets must not use LSH")
	}
}

// QB2-U06: LSH + exact Jaccard finds at least 98% of the near-duplicate pairs an exhaustive scan finds.
func TestLSHRecallAgainstExhaustiveScan(t *testing.T) {
	r := rand.New(rand.NewPCG(7, 11))
	owner := uuid.New()
	found, truth, falseHits := 0, 0, 0
	for trial := 0; trial < 2000; trial++ {
		base := randomTokens(r, 8+r.IntN(6))
		variant := append([]string{}, base...)
		// Replace 0-3 tokens so Jaccard spans the 0.7 threshold.
		for i := 0; i < r.IntN(4); i++ {
			variant[r.IntN(len(variant))] = fmt.Sprintf("x%d", r.IntN(1_000_000))
		}
		a, b := TokenSet(uniq(base)), TokenSet(uniq(variant))
		ok, _ := NearDuplicate(a, b, DefaultNearDupThreshold)
		cand := overlaps(LSHBuckets(owner, uniq(base)), LSHBuckets(owner, uniq(variant)))
		switch {
		case ok:
			truth++
			if cand {
				found++
			}
		case cand:
			falseHits++ // harmless: the exact check rejects it
		}
	}
	recall := float64(found) / float64(truth)
	t.Logf("pairs=%d recall=%.4f extra candidates=%d", truth, recall, falseHits)
	if truth < 500 || recall < 0.98 {
		t.Fatalf("recall %.4f over %d true pairs is below 0.98", recall, truth)
	}
}

func uniq(in []string) []string {
	seen := map[string]struct{}{}
	out := make([]string, 0, len(in))
	for _, s := range in {
		if _, ok := seen[s]; !ok {
			seen[s] = struct{}{}
			out = append(out, s)
		}
	}
	return out
}

func BenchmarkLSHBuckets(b *testing.B) {
	owner := uuid.New()
	tokens := []string{"goroutine", "leak", "detect", "service", "profil", "memory", "channel", "context", "cancel", "timeout"}
	for i := 0; i < b.N; i++ {
		LSHBuckets(owner, tokens)
	}
}
