// Package service runs the Recruiter knowledge base behind reverse questions (KAN-416): the document library, the
// ingestion job, retrieval and the grounded answer pipeline. spec/SPEC-KAN-416-reverse-questions.md.
package service

import (
	"bytes"
	"context"
	"io"
	"path"
	"strings"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/google/uuid"
)

const recruiterRole = "recruiter"

// Store is the part of the object store the library uses.
type Store interface {
	Upload(ctx context.Context, body io.ReadSeeker, contentType string) (string, error)
	Delete(ctx context.Context, key string) error
}

// NewDocument is a document row to create, in status processing.
type NewDocument struct {
	RecruiterID uuid.UUID
	Title       string
	FileName    string
	MimeType    string
	SizeBytes   int64
	ObjectKey   string
	Replaces    *uuid.UUID
}

// Repository stores the library. Every read and write is scoped to the Recruiter who owns the document.
type Repository interface {
	CountDocuments(ctx context.Context, recruiterID uuid.UUID) (int, error)
	CreateDocument(ctx context.Context, d NewDocument) (domain.Document, error)
	ListDocuments(ctx context.Context, recruiterID uuid.UUID) ([]domain.Document, error)
	GetDocument(ctx context.Context, recruiterID, id uuid.UUID) (domain.Document, error)
	ListPassages(ctx context.Context, documentID uuid.UUID) ([]domain.Passage, error)
	// Approve moves a document from review to active. When it replaces another document, the posting links move
	// to it and the old one is retired in the same transaction; its object key is returned for deletion.
	Approve(ctx context.Context, recruiterID, id uuid.UUID) (domain.Document, string, error)
	// Retry sends a document that failed on the provider back to processing.
	Retry(ctx context.Context, recruiterID, id uuid.UUID) (domain.Document, error)
	// Delete retires a document, its passages and its posting links, and returns its object key.
	Delete(ctx context.Context, recruiterID, id uuid.UUID) (string, error)

	// SetPostingDocuments replaces a posting's documents; every id must be the Recruiter's own active document.
	SetPostingDocuments(ctx context.Context, recruiterID, postingID uuid.UUID, ids []uuid.UUID) ([]domain.Document, error)
	PostingDocuments(ctx context.Context, recruiterID, postingID uuid.UUID) ([]domain.Document, error)
	HasPostingDocuments(ctx context.Context, postingID uuid.UUID) (bool, error)
	// SearchVector and SearchText rank the passages of a posting's active documents of its owner.
	SearchVector(ctx context.Context, postingID uuid.UUID, query []float32, depth int) ([]domain.Hit, error)
	SearchText(ctx context.Context, postingID uuid.UUID, question string, depth int) ([]domain.Hit, error)
	// CandidateQuestions reads the reverse questions of the Application's interview, for the posting's owner.
	CandidateQuestions(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) ([]domain.CandidateQuestion, error)
}

// Service is the Recruiter knowledge base.
type Service struct {
	repo     Repository
	store    Store
	ingest   *ingestion
	answer   *answering
	reranker Reranker
	uploads  uploadgrant.Uploads
}

func NewService(repo Repository, store Store) *Service {
	return &Service{repo: repo, store: store, reranker: KeepOrder{}}
}

// Upload is one file the Recruiter adds to the library, optionally as a new version of an existing document.
type Upload struct {
	Title    string
	FileName string
	MimeType string
	Data     []byte
	Replaces *uuid.UUID
}

const maxTitleChars = 200

// Upload stores the file and creates the document in status processing; the ingestion job takes it from there.
// A new version of an existing document does not count against the limit: the old one retires when the new one
// is approved.
func (s *Service) Upload(ctx context.Context, recruiterID uuid.UUID, role string, in Upload) (domain.Document, error) {
	if role != recruiterRole {
		return domain.Document{}, domain.ErrForbidden
	}
	if int64(len(in.Data)) > domain.MaxBytes {
		return domain.Document{}, domain.ErrFileTooLarge
	}
	if !domain.Supported(in.MimeType) {
		return domain.Document{}, domain.ErrUnsupportedType
	}
	if len(in.Data) == 0 {
		return domain.Document{}, domain.ErrEmptyFile
	}
	fileName := strings.TrimSpace(path.Base(strings.ReplaceAll(in.FileName, "\\", "/")))
	if fileName == "" || fileName == "." || fileName == "/" {
		fileName = "document"
	}
	if utf8.RuneCountInString(fileName) > 255 {
		fileName = string([]rune(fileName)[:255])
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = strings.TrimSpace(strings.TrimSuffix(fileName, path.Ext(fileName)))
	}
	if title == "" || utf8.RuneCountInString(title) > maxTitleChars {
		return domain.Document{}, domain.ErrInvalidTitle
	}
	if in.Replaces != nil {
		if _, err := s.repo.GetDocument(ctx, recruiterID, *in.Replaces); err != nil {
			return domain.Document{}, err
		}
	} else {
		n, err := s.repo.CountDocuments(ctx, recruiterID)
		if err != nil {
			return domain.Document{}, err
		}
		if n >= domain.MaxDocuments {
			return domain.Document{}, domain.ErrLimitReached
		}
	}
	key, err := s.store.Upload(ctx, bytes.NewReader(in.Data), in.MimeType)
	if err != nil {
		return domain.Document{}, err
	}
	doc, err := s.repo.CreateDocument(ctx, NewDocument{
		RecruiterID: recruiterID, Title: title, FileName: fileName, MimeType: in.MimeType,
		SizeBytes: int64(len(in.Data)), ObjectKey: key, Replaces: in.Replaces,
	})
	if err != nil {
		s.removeObject(ctx, key)
		return domain.Document{}, err
	}
	return doc, nil
}

// List returns the Recruiter's documents, newest first.
func (s *Service) List(ctx context.Context, recruiterID uuid.UUID, role string) ([]domain.Document, error) {
	if role != recruiterRole {
		return nil, domain.ErrForbidden
	}
	return s.repo.ListDocuments(ctx, recruiterID)
}

// Passages returns the passages of one of the Recruiter's documents, for review.
func (s *Service) Passages(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) ([]domain.Passage, error) {
	if role != recruiterRole {
		return nil, domain.ErrForbidden
	}
	if _, err := s.repo.GetDocument(ctx, recruiterID, id); err != nil {
		return nil, err
	}
	return s.repo.ListPassages(ctx, id)
}

// Approve is the Recruiter's "Use for interviews": review becomes active. Nobody else approves documents.
func (s *Service) Approve(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.Document, error) {
	if role != recruiterRole {
		return domain.Document{}, domain.ErrForbidden
	}
	doc, retiredKey, err := s.repo.Approve(ctx, recruiterID, id)
	if err != nil {
		return domain.Document{}, err
	}
	if retiredKey != "" {
		s.removeObject(ctx, retiredKey)
	}
	return doc, nil
}

// Retry sends a document that failed on the AI provider back to processing.
func (s *Service) Retry(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.Document, error) {
	if role != recruiterRole {
		return domain.Document{}, domain.ErrForbidden
	}
	return s.repo.Retry(ctx, recruiterID, id)
}

// Delete removes a document from the library and from every posting. Replies already given in past sessions are
// kept as they were.
func (s *Service) Delete(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) error {
	if role != recruiterRole {
		return domain.ErrForbidden
	}
	key, err := s.repo.Delete(ctx, recruiterID, id)
	if err != nil {
		return err
	}
	s.removeObject(ctx, key)
	return nil
}

// removeObject deletes a stored file after the row change committed. A failure leaves an orphan object, which is
// logged and harmless: no row points at it.
func (s *Service) removeObject(ctx context.Context, key string) {
	if err := s.store.Delete(context.WithoutCancel(ctx), key); err != nil {
		logger.FromContext(ctx).Warn("knowledge document object was not deleted", logger.Op("knowledge.delete_object"))
	}
}

// CandidateQuestions is the Recruiter's "Candidate questions (not scored)" on an Application's result.
func (s *Service) CandidateQuestions(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) ([]domain.CandidateQuestion, error) {
	if role != recruiterRole {
		return nil, domain.ErrForbidden
	}
	return s.repo.CandidateQuestions(ctx, recruiterID, postingID, applicationID)
}
