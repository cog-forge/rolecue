package service

import (
	"context"
	"errors"
	"io"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/extract"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/google/uuid"
)

// Ingestion settings: documents per pass, and how long a claim lasts before another pass may take it again (an
// API that died mid-document must not leave it in processing forever).
const (
	ingestBatch = 5
	claimTTL    = 10 * time.Minute
)

// Claimed is a document a pass took to process.
type Claimed struct {
	ID          uuid.UUID
	RecruiterID uuid.UUID
	Title       string
	MimeType    string
	ObjectKey   string
}

// PassageVector is a passage with its embedding, ready to store.
type PassageVector struct {
	Ordinal      int
	SectionTitle string
	Content      string
	Embedding    []float32
}

// IngestRepository is what the ingestion job writes.
type IngestRepository interface {
	// ClaimDocuments takes up to limit documents in processing that no live pass holds, marking them as taken now.
	ClaimDocuments(ctx context.Context, now, staleBefore time.Time, limit int) ([]Claimed, error)
	// SavePassages replaces the document's passages and moves it to review, if it is still in processing.
	SavePassages(ctx context.Context, id uuid.UUID, model string, passages []PassageVector) error
	// FailDocument moves a document in processing to failed with the reason.
	FailDocument(ctx context.Context, id uuid.UUID, reason string) error
}

// Downloader reads a stored file.
type Downloader interface {
	Download(ctx context.Context, key string) (storage.Object, error)
}

// Extractor reads a file's text.
type Extractor interface {
	Extract(ctx context.Context, mimeType string, data []byte) (extract.Extracted, error)
}

// Embedder turns texts into vectors. ai.AzureEmbedder implements it.
type Embedder interface {
	Embed(ctx context.Context, texts []string) ([][]float32, error)
	Model() string
}

type ingestion struct {
	repo      IngestRepository
	objects   Downloader
	extractor Extractor
	embedder  Embedder
}

// SetIngestion turns on the ingestion job and the answer pipeline's embedding. Without it Ingest does nothing,
// which is the state when no embedding deployment is configured.
func (s *Service) SetIngestion(repo IngestRepository, objects Downloader, extractor Extractor, embedder Embedder) {
	s.ingest = &ingestion{repo: repo, objects: objects, extractor: extractor, embedder: embedder}
}

// Ingest is the knowledge ingestion job: it processes the documents waiting in processing and returns how many it
// finished, either to review or to failed. A failure of one document does not stop the others.
func (s *Service) Ingest(ctx context.Context, now time.Time) (int, error) {
	if s.ingest == nil {
		return 0, nil
	}
	claimed, err := s.ingest.repo.ClaimDocuments(ctx, now, now.Add(-claimTTL), ingestBatch)
	if err != nil {
		return 0, err
	}
	done := 0
	for _, doc := range claimed {
		if err := s.process(ctx, doc); err != nil {
			logger.FromContext(ctx).Error("knowledge document was not processed", logger.Op("knowledge.ingest"),
				logger.String("document_id", doc.ID.String()), logger.Error(err))
			continue
		}
		done++
	}
	return done, nil
}

func (s *Service) process(ctx context.Context, doc Claimed) error {
	data, err := s.download(ctx, doc.ObjectKey)
	if err != nil {
		return s.ingest.repo.FailDocument(ctx, doc.ID, domain.ReasonProvider)
	}
	text, err := s.ingest.extractor.Extract(ctx, doc.MimeType, data)
	var refused *extract.Error
	if errors.As(err, &refused) {
		return s.ingest.repo.FailDocument(ctx, doc.ID, refused.Reason)
	}
	if err != nil {
		return s.ingest.repo.FailDocument(ctx, doc.ID, domain.ReasonProvider)
	}
	drafts := domain.Split(doc.Title, text.Text)
	if len(drafts) == 0 {
		return s.ingest.repo.FailDocument(ctx, doc.ID, domain.ReasonEmpty)
	}
	texts := make([]string, len(drafts))
	for i, d := range drafts {
		texts[i] = d.EmbedText
	}
	vectors, err := s.ingest.embedder.Embed(ctx, texts)
	if err != nil || len(vectors) != len(drafts) {
		return s.ingest.repo.FailDocument(ctx, doc.ID, domain.ReasonProvider)
	}
	passages := make([]PassageVector, len(drafts))
	for i, d := range drafts {
		passages[i] = PassageVector{Ordinal: d.Ordinal, SectionTitle: d.SectionTitle, Content: d.Content, Embedding: vectors[i]}
	}
	return s.ingest.repo.SavePassages(ctx, doc.ID, s.ingest.embedder.Model(), passages)
}

func (s *Service) download(ctx context.Context, key string) ([]byte, error) {
	obj, err := s.ingest.objects.Download(ctx, key)
	if err != nil {
		return nil, err
	}
	defer func() { _ = obj.Body.Close() }()
	return io.ReadAll(io.LimitReader(obj.Body, domain.MaxBytes+1))
}
