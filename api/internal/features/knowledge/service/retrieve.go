package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/google/uuid"
)

// Reranker reorders the fused passages. The v1 implementation keeps the order; a cross-encoder can be added when
// the evaluation shows the right passage missing from the top passages too often (spec: Approach).
type Reranker interface {
	Rerank(ctx context.Context, question string, hits []domain.Hit) ([]domain.Hit, error)
}

// KeepOrder is the reranker that changes nothing.
type KeepOrder struct{}

func (KeepOrder) Rerank(_ context.Context, _ string, hits []domain.Hit) ([]domain.Hit, error) {
	return hits, nil
}

// SetPostingDocuments replaces the documents a posting answers from with the given set: the Recruiter's own active
// documents only. Selection is explicit, so a new document never answers for a posting by default.
func (s *Service) SetPostingDocuments(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, ids []uuid.UUID) ([]domain.Document, error) {
	if role != recruiterRole {
		return nil, domain.ErrForbidden
	}
	return s.repo.SetPostingDocuments(ctx, recruiterID, postingID, ids)
}

// PostingDocuments returns the documents the posting answers from.
func (s *Service) PostingDocuments(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID) ([]domain.Document, error) {
	if role != recruiterRole {
		return nil, domain.ErrForbidden
	}
	return s.repo.PostingDocuments(ctx, recruiterID, postingID)
}

// HasPostingDocuments reports whether a posting has at least one active document, which is what a recruitment
// session needs for its reverse-question phase. A system read: no caller role.
func (s *Service) HasPostingDocuments(ctx context.Context, postingID uuid.UUID) (bool, error) {
	return s.repo.HasPostingDocuments(ctx, postingID)
}

// Search returns the passages a reply for the posting may use: vector and full-text rankings over the posting's
// active documents of its owner, fused with RRF, then reranked.
func (s *Service) Search(ctx context.Context, postingID uuid.UUID, question string, vector []float32) ([]domain.Hit, error) {
	byVector, err := s.repo.SearchVector(ctx, postingID, vector, domain.SearchDepth)
	if err != nil {
		return nil, err
	}
	byText, err := s.repo.SearchText(ctx, postingID, question, domain.SearchDepth)
	if err != nil {
		return nil, err
	}
	hits := domain.Fuse(byVector, byText, domain.RRFK, domain.TopPassages)
	return s.reranker.Rerank(ctx, question, hits)
}
