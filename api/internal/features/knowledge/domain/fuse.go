package domain

import (
	"bytes"
	"sort"

	"github.com/google/uuid"
)

// Hit is a passage found for a question. Similarity is the cosine similarity of its vector to the question's,
// 0 for a passage found by full-text search only.
type Hit struct {
	PassageID     uuid.UUID
	DocumentID    uuid.UUID
	DocumentTitle string
	SectionTitle  string
	Content       string
	Similarity    float64
}

// Retrieval sizes (spec: Pipeline).
const (
	SearchDepth = 20
	RRFK        = 60
	TopPassages = 8
)

// Fuse merges the vector and the full-text rankings with Reciprocal Rank Fusion: each passage scores the sum of
// 1/(k+rank) over the lists it is in, rank counted from 1. Ties keep the vector order, then the passage id, so
// the same inputs always give the same order. A passage in both lists keeps its vector similarity.
func Fuse(vector, text []Hit, k, limit int) []Hit {
	type entry struct {
		hit        Hit
		score      float64
		vectorRank int
	}
	byID := map[uuid.UUID]*entry{}
	var order []*entry
	add := func(h Hit, rank int, fromVector bool) {
		e, ok := byID[h.PassageID]
		if !ok {
			e = &entry{hit: h, vectorRank: 1 << 30}
			byID[h.PassageID] = e
			order = append(order, e)
		}
		e.score += 1 / float64(k+rank)
		if fromVector {
			e.hit, e.vectorRank = h, rank
		}
	}
	for i, h := range vector {
		add(h, i+1, true)
	}
	for i, h := range text {
		add(h, i+1, false)
	}
	sort.SliceStable(order, func(i, j int) bool {
		a, b := order[i], order[j]
		if a.score != b.score {
			return a.score > b.score
		}
		if a.vectorRank != b.vectorRank {
			return a.vectorRank < b.vectorRank
		}
		return bytes.Compare(a.hit.PassageID[:], b.hit.PassageID[:]) < 0
	})
	if len(order) > limit {
		order = order[:limit]
	}
	out := make([]Hit, len(order))
	for i, e := range order {
		out[i] = e.hit
	}
	return out
}

// BestSimilarity is the highest vector similarity among the hits, 0 when there is none: the relevance gate.
func BestSimilarity(hits []Hit) float64 {
	best := 0.0
	for _, h := range hits {
		best = max(best, h.Similarity)
	}
	return best
}
