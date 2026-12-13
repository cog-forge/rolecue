package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/google/uuid"
)

type stubDupRepo struct {
	exact      map[string]domain.ExistingSummary
	near       [][]domain.NearDupCandidate
	exactErr   error
	nearErr    error
	exactCalls int
	nearCalls  int
}

func (s *stubDupRepo) FindExactActiveBatch(context.Context, uuid.UUID, []string) (map[string]domain.ExistingSummary, error) {
	s.exactCalls++
	return s.exact, s.exactErr
}

func (s *stubDupRepo) FindNearDuplicateCandidatesBatch(_ context.Context, _ uuid.UUID, sets [][]string) ([][]domain.NearDupCandidate, error) {
	s.nearCalls++
	if s.nearErr != nil {
		return nil, s.nearErr
	}
	if s.near != nil {
		return s.near, nil
	}
	return make([][]domain.NearDupCandidate, len(sets)), nil
}

func chain(r *stubDupRepo) []Detector {
	return []Detector{ExactDetector{repo: r}, LexicalDetector{repo: r}}
}

func cands(texts ...string) []Candidate {
	out := make([]Candidate, len(texts))
	for i, t := range texts {
		out[i] = newCandidate(uuid.New(), t)
	}
	return out
}

// QB2-U09: exact matches win and are not offered to the lexical detector; each detector queries once per batch.
func TestRunDetectorsOrderAndBatchedQueries(t *testing.T) {
	items := cands("How do you detect a goroutine leak in Go?", "Explain how channels work in Go concurrency")
	bankID := uuid.New()
	repo := &stubDupRepo{exact: map[string]domain.ExistingSummary{items[0].Hash: {ID: bankID, UpdatedAt: time.Now()}}}

	out := RunDetectors(context.Background(), uuid.New(), items, chain(repo))

	m := out.ByRef[items[0].Ref]
	if m.Status != domain.MatchExactDuplicate || m.Layer != "exact" || m.Existing == nil || m.Existing.ID != bankID {
		t.Fatalf("expected exact bank match, got %+v", m)
	}
	if _, ok := out.ByRef[items[1].Ref]; ok {
		t.Fatalf("unrelated item must stay new")
	}
	if repo.exactCalls != 1 || repo.nearCalls != 1 {
		t.Fatalf("want 1 exact + 1 lexical query for the batch, got %d + %d", repo.exactCalls, repo.nearCalls)
	}
}

// QB2-U10: a failing detector degrades to "not checked", never to an error.
func TestRunDetectorsDegradesOnDetectorError(t *testing.T) {
	items := cands("Describe the CAP theorem")
	repo := &stubDupRepo{nearErr: errors.New("db down")}

	out := RunDetectors(context.Background(), uuid.New(), items, chain(repo))

	if _, ok := out.Skipped[items[0].Ref]; !ok {
		t.Fatalf("item must be flagged as not checked")
	}
	if len(out.ByRef) != 0 {
		t.Fatalf("no match expected, got %+v", out.ByRef)
	}
}

// QB2-U11: duplicates inside the batch are found without any bank hit (exact and near).
func TestRunDetectorsInBatchDuplicates(t *testing.T) {
	items := cands(
		"What is the difference between a mutex and a semaphore in operating systems?",
		"what is the difference between a mutex and a semaphore in operating systems",
		"What is the difference between a mutex and a binary semaphore in operating systems?",
		"Explain database indexing strategies",
	)
	out := RunDetectors(context.Background(), uuid.New(), items, chain(&stubDupRepo{}))

	if m := out.ByRef[items[1].Ref]; m.Status != domain.MatchExactDuplicate || m.BatchRef == nil || *m.BatchRef != items[0].Ref {
		t.Fatalf("item 1 should be an exact duplicate of item 0, got %+v", m)
	}
	m := out.ByRef[items[2].Ref]
	if m.Status != domain.MatchSimilar || m.BatchRef == nil {
		t.Fatalf("item 2 should be similar to an earlier batch item, got %+v", m)
	}
	if _, ok := out.ByRef[items[3].Ref]; ok {
		t.Fatalf("item 3 is unrelated")
	}
	if _, ok := out.ByRef[items[0].Ref]; ok {
		t.Fatalf("first item has no earlier duplicate")
	}
}

// Lexical match against the bank keeps the best score and exposes neighbours for the semantic check.
func TestLexicalDetectorBankMatchAndNeighbours(t *testing.T) {
	items := cands("How would you detect a goroutine leak in a Go service?")
	near := domain.ExistingSummary{ID: uuid.New(), Content: "How do you detect a goroutine leak in a Go service?"}
	far := domain.ExistingSummary{ID: uuid.New(), Content: "Explain Go service configuration"}
	repo := &stubDupRepo{near: [][]domain.NearDupCandidate{{
		{Existing: far, SearchTokens: questiontext.SortedTokens(far.Content)},
		{Existing: near, SearchTokens: questiontext.SortedTokens(near.Content)},
	}}}

	out := RunDetectors(context.Background(), uuid.New(), items, chain(repo))

	m := out.ByRef[items[0].Ref]
	if m.Status != domain.MatchSimilar || m.Existing == nil || m.Existing.ID != near.ID {
		t.Fatalf("expected similar match with the nearest bank row, got %+v", m)
	}
	ref := semanticReference(out.Neighbours, []uuid.UUID{items[0].Ref})
	if len(ref) != 2 || ref[0].ID != near.ID {
		t.Fatalf("neighbours must be ranked best-first, got %+v", ref)
	}
}
