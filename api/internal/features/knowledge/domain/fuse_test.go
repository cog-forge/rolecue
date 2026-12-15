package domain

import (
	"testing"

	"github.com/google/uuid"
)

func hit(name string, similarity float64) Hit {
	return Hit{PassageID: uuid.NewSHA1(uuid.Nil, []byte(name)), Content: name, Similarity: similarity}
}

func names(hits []Hit) []string {
	out := make([]string, len(hits))
	for i, h := range hits {
		out[i] = h.Content
	}
	return out
}

func TestFuse(t *testing.T) {
	vector := []Hit{hit("a", 0.9), hit("b", 0.8), hit("c", 0.7)}
	text := []Hit{hit("c", 0), hit("d", 0)}
	got := Fuse(vector, text, 60, 8)
	if want := []string{"c", "a", "b", "d"}; joined(names(got)) != joined(want) {
		t.Fatalf("order = %v, want %v", names(got), want)
	}
	if got[0].Similarity != 0.7 {
		t.Fatalf("c keeps its vector similarity, got %v", got[0].Similarity)
	}
	if got[3].Similarity != 0 {
		t.Fatalf("a text-only hit has no similarity, got %v", got[3].Similarity)
	}
	if got := Fuse(vector, text, 60, 2); joined(names(got)) != joined([]string{"c", "a"}) {
		t.Fatalf("limit 2 = %v", names(got))
	}
	if got := Fuse(nil, nil, 60, 8); len(got) != 0 {
		t.Fatalf("empty = %v", got)
	}
}

func TestBestSimilarity(t *testing.T) {
	if got := BestSimilarity([]Hit{hit("a", 0.2), hit("b", 0.6), hit("c", 0)}); got != 0.6 {
		t.Fatalf("best = %v", got)
	}
	if got := BestSimilarity(nil); got != 0 {
		t.Fatalf("none = %v", got)
	}
}

func joined(s []string) string {
	out := ""
	for _, v := range s {
		out += v + ","
	}
	return out
}
