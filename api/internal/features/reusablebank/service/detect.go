package service

import (
	"context"
	"sort"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/google/uuid"
)

// Candidate is one question of a save batch prepared once (hash and tokens) for every detector.
type Candidate struct {
	Ref      uuid.UUID
	Hash     string
	Tokens   []string
	TokenSet map[string]struct{}
}

func newCandidate(ref uuid.UUID, content string) Candidate {
	sorted := questiontext.SortedTokens(content)
	return Candidate{
		Ref:      ref,
		Hash:     questiontext.NormalizedHash(content),
		Tokens:   sorted,
		TokenSet: questiontext.TokenSet(sorted),
	}
}

// Match is one detector finding. Exactly one of Existing or BatchRef is set.
type Match struct {
	Ref      uuid.UUID
	Existing *domain.ExistingSummary
	BatchRef *uuid.UUID
	Layer    string
	Status   string
	Score    float64
}

// DetectResult is what a detector returns for a batch. Neighbours are the closest bank rows per item
// (used to give the semantic check the rows most likely to be paraphrases instead of "the newest 40").
type DetectResult struct {
	Matches    []Match
	Neighbours map[uuid.UUID][]domain.ExistingSummary
}

// Detector is one duplicate-detection strategy. Detectors run in order; an item that already has a
// stronger match is not offered to later detectors.
type Detector interface {
	Name() string
	Detect(ctx context.Context, ownerID uuid.UUID, items []Candidate) (DetectResult, error)
}

// DuplicateRepository is the persistence slice the built-in detectors need.
type DuplicateRepository interface {
	FindExactActiveBatch(ctx context.Context, ownerID uuid.UUID, hashes []string) (map[string]domain.ExistingSummary, error)
	FindLexicalCandidates(ctx context.Context, ownerID uuid.UUID, tokenSets [][]string) ([][]domain.NearDupCandidate, error)
}

// DetectionOutcome is the merged result of a detector chain.
type DetectionOutcome struct {
	ByRef      map[uuid.UUID]Match
	Neighbours map[uuid.UUID][]domain.ExistingSummary
	// Skipped lists items whose duplicate check could not run because a detector failed (N-6).
	Skipped map[uuid.UUID]struct{}
}

// RunDetectors runs the chain. A failing detector degrades to "not checked" for the items it would have
// covered; it never fails the whole preview.
func RunDetectors(ctx context.Context, ownerID uuid.UUID, items []Candidate, chain []Detector) DetectionOutcome {
	out := DetectionOutcome{
		ByRef:      make(map[uuid.UUID]Match, len(items)),
		Neighbours: make(map[uuid.UUID][]domain.ExistingSummary),
		Skipped:    make(map[uuid.UUID]struct{}),
	}
	for _, d := range chain {
		pending := make([]Candidate, 0, len(items))
		for _, it := range items {
			if _, done := out.ByRef[it.Ref]; !done {
				pending = append(pending, it)
			}
		}
		if len(pending) == 0 {
			break
		}
		res, err := d.Detect(ctx, ownerID, pending)
		if err != nil {
			logger.FromContext(ctx).Warn("question bank duplicate detector failed", logger.Op("reusablebank.detect"), logger.String("detector", d.Name()), logger.String("error", err.Error()))
			for _, it := range pending {
				out.Skipped[it.Ref] = struct{}{}
			}
			continue
		}
		for _, m := range res.Matches {
			out.ByRef[m.Ref] = m
			delete(out.Skipped, m.Ref)
		}
		for ref, n := range res.Neighbours {
			out.Neighbours[ref] = n
		}
	}
	return out
}

// ExactDetector finds identical normalized text in the active Bank (one batched query) and earlier in the batch.
type ExactDetector struct{ repo DuplicateRepository }

func (ExactDetector) Name() string { return "exact" }

func (d ExactDetector) Detect(ctx context.Context, ownerID uuid.UUID, items []Candidate) (DetectResult, error) {
	hashes := make([]string, 0, len(items))
	for _, it := range items {
		hashes = append(hashes, it.Hash)
	}
	bank, err := d.repo.FindExactActiveBatch(ctx, ownerID, hashes)
	if err != nil {
		return DetectResult{}, err
	}
	firstByHash := make(map[string]uuid.UUID, len(items))
	var res DetectResult
	for _, it := range items {
		if ex, ok := bank[it.Hash]; ok {
			existing := ex
			res.Matches = append(res.Matches, Match{Ref: it.Ref, Existing: &existing, Layer: "exact", Status: domain.MatchExactDuplicate, Score: 1})
			continue
		}
		if first, ok := firstByHash[it.Hash]; ok {
			ref := first
			res.Matches = append(res.Matches, Match{Ref: it.Ref, BatchRef: &ref, Layer: "exact", Status: domain.MatchExactDuplicate, Score: 1})
			continue
		}
		firstByHash[it.Hash] = it.Ref
	}
	return res, nil
}

// LexicalDetector scores token overlap against the Bank (one batched candidate query) and against earlier
// batch items through an inverted index, so the in-batch comparison is not O(n²).
type LexicalDetector struct{ repo DuplicateRepository }

func (LexicalDetector) Name() string { return "lexical" }

func (d LexicalDetector) Detect(ctx context.Context, ownerID uuid.UUID, items []Candidate) (DetectResult, error) {
	tokenSets := make([][]string, len(items))
	for i, it := range items {
		tokenSets[i] = it.Tokens
	}
	candidates, err := d.repo.FindLexicalCandidates(ctx, ownerID, tokenSets)
	if err != nil {
		return DetectResult{}, err
	}

	res := DetectResult{Neighbours: make(map[uuid.UUID][]domain.ExistingSummary, len(items))}
	index := make(map[string][]int) // token -> positions of earlier items
	for i, it := range items {
		var (
			bestScore float64
			bestBank  *domain.ExistingSummary
			bestBatch *uuid.UUID
		)
		ranked := make([]scoredExisting, 0, len(candidates[i]))
		for _, cand := range candidates[i] {
			sim := questiontext.Similarity(it.TokenSet, questiontext.TokenSet(cand.SearchTokens))
			ranked = append(ranked, scoredExisting{existing: cand.Existing, score: sim})
			if ok, score := questiontext.NearDuplicate(it.TokenSet, questiontext.TokenSet(cand.SearchTokens), questiontext.DefaultNearDupThreshold); ok && score > bestScore {
				bestScore = score
				existing := cand.Existing
				bestBank = &existing
			}
		}
		res.Neighbours[it.Ref] = topExisting(ranked, semanticNeighboursPerItem)

		seen := make(map[int]struct{})
		for tok := range it.TokenSet {
			for _, pos := range index[tok] {
				if _, dup := seen[pos]; dup {
					continue
				}
				seen[pos] = struct{}{}
				earlier := items[pos]
				if ok, score := questiontext.NearDuplicate(it.TokenSet, earlier.TokenSet, questiontext.DefaultNearDupThreshold); ok && score > bestScore {
					bestScore = score
					bestBank = nil
					ref := earlier.Ref
					bestBatch = &ref
				}
			}
		}
		for tok := range it.TokenSet {
			index[tok] = append(index[tok], i)
		}

		switch {
		case bestBank != nil:
			res.Matches = append(res.Matches, Match{Ref: it.Ref, Existing: bestBank, Layer: "lexical", Status: domain.MatchSimilar, Score: bestScore})
		case bestBatch != nil:
			res.Matches = append(res.Matches, Match{Ref: it.Ref, BatchRef: bestBatch, Layer: "lexical", Status: domain.MatchSimilar, Score: bestScore})
		}
	}
	return res, nil
}

const (
	semanticNeighboursPerItem = 5
	semanticMaxExisting       = 60
	semanticMinExisting       = 20
)

type scoredExisting struct {
	existing domain.ExistingSummary
	score    float64
}

func topExisting(in []scoredExisting, n int) []domain.ExistingSummary {
	sort.SliceStable(in, func(a, b int) bool { return in[a].score > in[b].score })
	if len(in) > n {
		in = in[:n]
	}
	out := make([]domain.ExistingSummary, 0, len(in))
	for _, s := range in {
		out = append(out, s.existing)
	}
	return out
}

// semanticReference merges per-item lexical neighbours into the bounded reference set the AI check reads.
func semanticReference(neighbours map[uuid.UUID][]domain.ExistingSummary, order []uuid.UUID) []domain.ExistingSummary {
	seen := make(map[uuid.UUID]struct{})
	out := make([]domain.ExistingSummary, 0, semanticMaxExisting)
	for _, ref := range order {
		for _, e := range neighbours[ref] {
			if _, dup := seen[e.ID]; dup {
				continue
			}
			seen[e.ID] = struct{}{}
			out = append(out, e)
			if len(out) >= semanticMaxExisting {
				return out
			}
		}
	}
	return out
}

// NewExactDetector and NewLexicalDetector build the built-in detectors for callers outside the package (benchmarks).
func NewExactDetector(repo DuplicateRepository) Detector { return ExactDetector{repo: repo} }

// NewLexicalDetector builds the lexical detector over a repository.
func NewLexicalDetector(repo DuplicateRepository) Detector { return LexicalDetector{repo: repo} }
