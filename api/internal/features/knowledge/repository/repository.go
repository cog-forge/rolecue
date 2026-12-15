package repository

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pgvector/pgvector-go"
)

// Repository stores the Recruiter knowledge base.
type Repository struct {
	pool    *pgxpool.Pool
	queries *Queries
}

var (
	_ service.Repository       = (*Repository)(nil)
	_ service.IngestRepository = (*Repository)(nil)
)

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool, queries: New(pool)}
}

func (r *Repository) CountDocuments(ctx context.Context, recruiterID uuid.UUID) (int, error) {
	n, err := r.queries.CountDocuments(ctx, recruiterID)
	if err != nil {
		return 0, persistenceError(err)
	}
	return int(n), nil
}

func (r *Repository) CreateDocument(ctx context.Context, d service.NewDocument) (domain.Document, error) {
	row, err := r.queries.CreateDocument(ctx, CreateDocumentParams{
		RecruiterID: d.RecruiterID, Title: d.Title, FileName: d.FileName, MimeType: d.MimeType,
		SizeBytes: d.SizeBytes, ObjectKey: d.ObjectKey, ReplacesID: d.Replaces,
	})
	if err != nil {
		return domain.Document{}, persistenceError(err)
	}
	return toDocument(row.ID, row.RecruiterID, row.Title, row.FileName, row.MimeType, row.SizeBytes, row.ObjectKey,
		row.Status, row.FailureReason, row.ReplacesID, row.CreatedAt, row.UpdatedAt, 0, 0), nil
}

func (r *Repository) ListDocuments(ctx context.Context, recruiterID uuid.UUID) ([]domain.Document, error) {
	rows, err := r.queries.ListDocuments(ctx, recruiterID)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.Document, len(rows))
	for i, row := range rows {
		out[i] = toDocument(row.ID, row.RecruiterID, row.Title, row.FileName, row.MimeType, row.SizeBytes, row.ObjectKey,
			row.Status, row.FailureReason, row.ReplacesID, row.CreatedAt, row.UpdatedAt, row.PassageCount, row.PostingCount)
	}
	return out, nil
}

func (r *Repository) GetDocument(ctx context.Context, recruiterID, id uuid.UUID) (domain.Document, error) {
	return readDocument(ctx, r.queries, recruiterID, id)
}

func readDocument(ctx context.Context, q *Queries, recruiterID, id uuid.UUID) (domain.Document, error) {
	row, err := q.GetDocument(ctx, GetDocumentParams{ID: id, RecruiterID: recruiterID})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Document{}, domain.ErrDocumentNotFound
	}
	if err != nil {
		return domain.Document{}, persistenceError(err)
	}
	return toDocument(row.ID, row.RecruiterID, row.Title, row.FileName, row.MimeType, row.SizeBytes, row.ObjectKey,
		row.Status, row.FailureReason, row.ReplacesID, row.CreatedAt, row.UpdatedAt, row.PassageCount, row.PostingCount), nil
}

func (r *Repository) ListPassages(ctx context.Context, documentID uuid.UUID) ([]domain.Passage, error) {
	rows, err := r.queries.ListPassages(ctx, documentID)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.Passage, len(rows))
	for i, row := range rows {
		out[i] = domain.Passage{ID: row.ID, Ordinal: int(row.Ordinal), SectionTitle: row.SectionTitle, Content: row.Content}
	}
	return out, nil
}

func (r *Repository) Approve(ctx context.Context, recruiterID, id uuid.UUID) (domain.Document, string, error) {
	var doc domain.Document
	var retiredKey string
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		replaces, err := q.ActivateDocument(ctx, ActivateDocumentParams{ID: id, RecruiterID: recruiterID})
		if errors.Is(err, pgx.ErrNoRows) {
			if _, getErr := readDocument(ctx, q, recruiterID, id); getErr != nil {
				return getErr
			}
			return domain.ErrInvalidState
		}
		if err != nil {
			return err
		}
		if replaces != nil {
			key, retireErr := retire(ctx, q, recruiterID, *replaces, &id)
			if retireErr != nil && !errors.Is(retireErr, domain.ErrDocumentNotFound) {
				return retireErr
			}
			retiredKey = key
		}
		doc, err = readDocument(ctx, q, recruiterID, id)
		return err
	})
	if err != nil {
		return domain.Document{}, "", persistenceError(err)
	}
	return doc, retiredKey, nil
}

// retire soft-deletes a document and removes its passages and links, moving the links to successor first when
// there is one. It returns the object key.
func retire(ctx context.Context, q *Queries, recruiterID, id uuid.UUID, successor *uuid.UUID) (string, error) {
	key, err := q.RetireDocument(ctx, RetireDocumentParams{ID: id, RecruiterID: recruiterID})
	if errors.Is(err, pgx.ErrNoRows) {
		return "", domain.ErrDocumentNotFound
	}
	if err != nil {
		return "", err
	}
	if successor != nil {
		if err := q.CopyLinks(ctx, CopyLinksParams{NewID: *successor, OldID: id}); err != nil {
			return "", err
		}
	}
	if err := q.DeleteDocumentLinks(ctx, id); err != nil {
		return "", err
	}
	if err := q.DeleteDocumentPassages(ctx, id); err != nil {
		return "", err
	}
	return key, nil
}

func (r *Repository) Retry(ctx context.Context, recruiterID, id uuid.UUID) (domain.Document, error) {
	_, err := r.queries.RetryDocument(ctx, RetryDocumentParams{ID: id, RecruiterID: recruiterID})
	if errors.Is(err, pgx.ErrNoRows) {
		if _, getErr := r.GetDocument(ctx, recruiterID, id); getErr != nil {
			return domain.Document{}, getErr
		}
		return domain.Document{}, domain.ErrInvalidState
	}
	if err != nil {
		return domain.Document{}, persistenceError(err)
	}
	return r.GetDocument(ctx, recruiterID, id)
}

func (r *Repository) Delete(ctx context.Context, recruiterID, id uuid.UUID) (string, error) {
	var key string
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		var err error
		key, err = retire(ctx, r.queries.WithTx(tx), recruiterID, id, nil)
		return err
	})
	if err != nil {
		return "", persistenceError(err)
	}
	return key, nil
}

func toDocument(id, recruiterID uuid.UUID, title, fileName, mimeType string, size int64, key, status string,
	failure *string, replaces *uuid.UUID, created, updated pgtype.Timestamptz, passages, postings int32) domain.Document {
	d := domain.Document{
		ID: id, RecruiterID: recruiterID, Title: title, FileName: fileName, MimeType: mimeType, SizeBytes: size,
		ObjectKey: key, Status: domain.Status(status), ReplacesID: replaces, PassageCount: int(passages),
		PostingCount: int(postings), CreatedAt: created.Time, UpdatedAt: updated.Time,
	}
	if failure != nil {
		d.FailureReason = *failure
	}
	return d
}

func persistenceError(err error) error {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return err
	}
	return apperror.Wrap(apperror.CodeInternal, "knowledge persistence failed", err)
}

func (r *Repository) ClaimDocuments(ctx context.Context, now, staleBefore time.Time, limit int) ([]service.Claimed, error) {
	rows, err := r.queries.ClaimDocuments(ctx, ClaimDocumentsParams{
		Now: pgtype.Timestamptz{Time: now, Valid: true}, StaleBefore: pgtype.Timestamptz{Time: staleBefore, Valid: true}, Batch: int32(limit),
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]service.Claimed, len(rows))
	for i, row := range rows {
		out[i] = service.Claimed{ID: row.ID, RecruiterID: row.RecruiterID, Title: row.Title, MimeType: row.MimeType, ObjectKey: row.ObjectKey}
	}
	return out, nil
}

func (r *Repository) SavePassages(ctx context.Context, id uuid.UUID, model string, passages []service.PassageVector) error {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if _, err := q.LockProcessingDocument(ctx, id); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil // deleted or retried meanwhile: nothing to save
			}
			return err
		}
		if err := q.DeleteDocumentPassages(ctx, id); err != nil {
			return err
		}
		for _, p := range passages {
			if err := q.InsertPassage(ctx, InsertPassageParams{
				DocumentID: id, Ordinal: int32(p.Ordinal), SectionTitle: p.SectionTitle, Content: p.Content,
				Embedding: pgvector.NewVector(p.Embedding), EmbeddingModel: model,
			}); err != nil {
				return err
			}
		}
		return q.FinishProcessing(ctx, id)
	})
	return persistenceErrorOrNil(err)
}

func (r *Repository) FailDocument(ctx context.Context, id uuid.UUID, reason string) error {
	return persistenceErrorOrNil(r.queries.FailProcessing(ctx, FailProcessingParams{ID: id, Reason: &reason}))
}

func persistenceErrorOrNil(err error) error {
	if err == nil {
		return nil
	}
	return persistenceError(err)
}

// errPostingNotFound is a posting that does not exist or that another Recruiter owns.
var errPostingNotFound = apperror.New(apperror.CodeJobPostingNotFound, "This job posting does not exist.")

func (r *Repository) SetPostingDocuments(ctx context.Context, recruiterID, postingID uuid.UUID, ids []uuid.UUID) ([]domain.Document, error) {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		owned, err := q.PostingOwned(ctx, PostingOwnedParams{PostingID: postingID, RecruiterID: recruiterID})
		if err != nil {
			return err
		}
		if !owned {
			return errPostingNotFound
		}
		unique := uniqueIDs(ids)
		n, err := q.CountOwnActiveDocuments(ctx, CountOwnActiveDocumentsParams{RecruiterID: recruiterID, Ids: unique})
		if err != nil {
			return err
		}
		if int(n) != len(unique) {
			return domain.ErrDocumentNotFound
		}
		if err := q.DeletePostingLinks(ctx, postingID); err != nil {
			return err
		}
		for _, id := range unique {
			if err := q.InsertPostingLink(ctx, InsertPostingLinkParams{PostingID: postingID, DocumentID: id}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	return r.PostingDocuments(ctx, recruiterID, postingID)
}

func (r *Repository) PostingDocuments(ctx context.Context, recruiterID, postingID uuid.UUID) ([]domain.Document, error) {
	owned, err := r.queries.PostingOwned(ctx, PostingOwnedParams{PostingID: postingID, RecruiterID: recruiterID})
	if err != nil {
		return nil, persistenceError(err)
	}
	if !owned {
		return nil, errPostingNotFound
	}
	rows, err := r.queries.ListPostingDocuments(ctx, ListPostingDocumentsParams{PostingID: postingID, RecruiterID: recruiterID})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.Document, len(rows))
	for i, row := range rows {
		out[i] = toDocument(row.ID, row.RecruiterID, row.Title, row.FileName, row.MimeType, row.SizeBytes, row.ObjectKey,
			row.Status, row.FailureReason, row.ReplacesID, row.CreatedAt, row.UpdatedAt, row.PassageCount, row.PostingCount)
	}
	return out, nil
}

func (r *Repository) HasPostingDocuments(ctx context.Context, postingID uuid.UUID) (bool, error) {
	ok, err := r.queries.HasPostingDocuments(ctx, postingID)
	if err != nil {
		return false, persistenceError(err)
	}
	return ok, nil
}

func (r *Repository) SearchVector(ctx context.Context, postingID uuid.UUID, query []float32, depth int) ([]domain.Hit, error) {
	rows, err := r.queries.SearchVector(ctx, SearchVectorParams{Query: pgvector.NewVector(query), PostingID: postingID, Depth: int32(depth)})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.Hit, len(rows))
	for i, row := range rows {
		out[i] = domain.Hit{PassageID: row.ID, DocumentID: row.DocumentID, DocumentTitle: row.Title, SectionTitle: row.SectionTitle,
			Content: row.Content, Similarity: row.Similarity}
	}
	return out, nil
}

func (r *Repository) SearchText(ctx context.Context, postingID uuid.UUID, question string, depth int) ([]domain.Hit, error) {
	rows, err := r.queries.SearchText(ctx, SearchTextParams{PostingID: postingID, Question: question, Depth: int32(depth)})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.Hit, len(rows))
	for i, row := range rows {
		out[i] = domain.Hit{PassageID: row.ID, DocumentID: row.DocumentID, DocumentTitle: row.Title, SectionTitle: row.SectionTitle, Content: row.Content}
	}
	return out, nil
}

func uniqueIDs(ids []uuid.UUID) []uuid.UUID {
	seen := make(map[uuid.UUID]bool, len(ids))
	out := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

var errApplicationNotFound = apperror.New(apperror.CodeApplicationNotFound, "application not found")

func (r *Repository) CandidateQuestions(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) ([]domain.CandidateQuestion, error) {
	owned, err := r.queries.ApplicationOwned(ctx, ApplicationOwnedParams{ApplicationID: applicationID, PostingID: postingID, RecruiterID: recruiterID})
	if err != nil {
		return nil, persistenceError(err)
	}
	if !owned {
		return nil, errApplicationNotFound
	}
	rows, err := r.queries.ListCandidateQuestions(ctx, &applicationID)
	if err != nil {
		return nil, persistenceError(err)
	}
	// The Candidate's own words are read here, so the read is audited like a transcript read (KAN-296) and fails
	// closed: no audit row, no questions. An interview with nothing to read leaves no row.
	if len(rows) > 0 {
		if err := r.queries.InsertCandidateQuestionsAccess(ctx, InsertCandidateQuestionsAccessParams{
			RecruiterID: recruiterID, ApplicationID: &applicationID,
		}); err != nil {
			return nil, persistenceError(err)
		}
	}
	out := make([]domain.CandidateQuestion, 0, len(rows))
	for _, row := range rows {
		q := domain.CandidateQuestion{Question: row.Question, Documents: []string{}}
		if row.Reply != nil {
			q.Reply = *row.Reply
		}
		if row.ReplySource != nil {
			q.Source = *row.ReplySource
		}
		if row.FixedReason != nil {
			q.FixedReason = *row.FixedReason
		}
		var cited []uuid.UUID
		if len(row.Citations) > 0 {
			if err := json.Unmarshal(row.Citations, &cited); err != nil {
				return nil, persistenceError(err)
			}
		}
		if len(cited) > 0 {
			titles, err := r.queries.CitedDocumentTitles(ctx, cited)
			if err != nil {
				return nil, persistenceError(err)
			}
			q.Documents = append(q.Documents, titles...)
		}
		out = append(out, q)
	}
	return out, nil
}
