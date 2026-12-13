package repository

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository stores the Recruiter knowledge base.
type Repository struct {
	pool    *pgxpool.Pool
	queries *Queries
}

var _ service.Repository = (*Repository)(nil)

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
