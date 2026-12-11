package repository

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (r *Repository) ListActiveFrameworksForOwner(ctx context.Context, ownerID uuid.UUID) ([]domain.ClassificationFramework, error) {
	rows, err := r.queries.ListActiveFrameworksForOwner(ctx, ownerID)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.ClassificationFramework, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.ClassificationFramework{
			ID:          row.ID,
			Slug:        row.Slug,
			Name:        row.Name,
			Description: row.Description,
			SourceURL:   row.SourceUrl,
			IsDefault:   row.IsDefault,
			IsActive:    row.IsActive,
			ChunkCount:  row.ChunkCount,
			CreatedAt:   row.CreatedAt.Time,
			UpdatedAt:   row.UpdatedAt.Time,
		})
	}
	return out, nil
}

func (r *Repository) ListSystemFrameworks(ctx context.Context) ([]domain.ClassificationFramework, error) {
	rows, err := r.queries.ListSystemFrameworks(ctx)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.ClassificationFramework, 0, len(rows))
	for _, row := range rows {
		chunks, _ := r.ListFrameworkChunks(ctx, row.ID)
		out = append(out, domain.ClassificationFramework{
			ID:          row.ID,
			Slug:        row.Slug,
			Name:        row.Name,
			Description: row.Description,
			SourceURL:   row.SourceUrl,
			RawContent:  row.RawContent,
			IsDefault:   row.IsDefault,
			IsActive:    row.IsActive,
			ChunkCount:  row.ChunkCount,
			Chunks:      chunks,
			CreatedAt:   row.CreatedAt.Time,
			UpdatedAt:   row.UpdatedAt.Time,
		})
	}
	return out, nil
}

func (r *Repository) ResolveFrameworkForOwner(ctx context.Context, ownerID uuid.UUID, frameworkID *uuid.UUID) (*domain.ClassificationFramework, error) {
	if frameworkID != nil {
		row, err := r.queries.GetFrameworkForOwner(ctx, GetFrameworkForOwnerParams{
			ID:      *frameworkID,
			OwnerID: ownerID,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperror.New(apperror.CodeValidation, "classification framework not found")
		}
		if err != nil {
			return nil, persistenceError(err)
		}
		return &domain.ClassificationFramework{
			ID:          row.ID,
			Slug:        row.Slug,
			Name:        row.Name,
			Description: row.Description,
			SourceURL:   row.SourceUrl,
			IsDefault:   row.IsDefault,
			IsActive:    row.IsActive,
			ChunkCount:  row.ChunkCount,
			CreatedAt:   row.CreatedAt.Time,
			UpdatedAt:   row.UpdatedAt.Time,
		}, nil
	}

	row, err := r.queries.GetDefaultSystemFramework(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, persistenceError(err)
	}
	return &domain.ClassificationFramework{
		ID:          row.ID,
		Slug:        row.Slug,
		Name:        row.Name,
		Description: row.Description,
		SourceURL:   row.SourceUrl,
		IsDefault:   row.IsDefault,
		IsActive:    row.IsActive,
		ChunkCount:  row.ChunkCount,
		CreatedAt:   row.CreatedAt.Time,
		UpdatedAt:   row.UpdatedAt.Time,
	}, nil
}

func (r *Repository) ListFrameworkChunks(ctx context.Context, frameworkID uuid.UUID) ([]domain.FrameworkChunk, error) {
	rows, err := r.queries.ListFrameworkChunks(ctx, frameworkID)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.FrameworkChunk, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.FrameworkChunk{
			ID:             row.ID,
			FrameworkID:    row.FrameworkID,
			ChunkIndex:     row.ChunkIndex,
			SectionTitle:   row.SectionTitle,
			Content:        row.Content,
			DifficultyHint: row.DifficultyHint,
			Keywords:       nonNilStrings(row.Keywords),
		})
	}
	return out, nil
}

func (r *Repository) RetrieveFrameworkChunks(ctx context.Context, frameworkID uuid.UUID, queryText string, topK int32) ([]domain.FrameworkChunk, error) {
	rows, err := r.queries.RetrieveFrameworkChunks(ctx, RetrieveFrameworkChunksParams{
		FrameworkID: frameworkID,
		QueryText:   queryText,
		TopK:        topK,
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.FrameworkChunk, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.FrameworkChunk{
			ID:             row.ID,
			FrameworkID:    row.FrameworkID,
			ChunkIndex:     row.ChunkIndex,
			SectionTitle:   row.SectionTitle,
			Content:        row.Content,
			DifficultyHint: row.DifficultyHint,
			Keywords:       nonNilStrings(row.Keywords),
		})
	}
	return out, nil
}

func (r *Repository) CreateSystemFramework(ctx context.Context, slug string, in domain.UpsertFrameworkInput, chunks []domain.FrameworkChunk) (domain.ClassificationFramework, error) {
	var created domain.ClassificationFramework
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if in.IsDefault {
			if err := q.ClearSystemDefaultFrameworks(ctx); err != nil {
				return err
			}
		}
		id, err := q.InsertSystemFramework(ctx, InsertSystemFrameworkParams{
			Slug:        slug,
			Name:        in.Name,
			Description: in.Description,
			SourceUrl:   in.SourceURL,
			RawContent:  in.RawContent,
			IsDefault:   in.IsDefault,
			IsActive:    in.IsActive,
		})
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolation {
				return apperror.New(apperror.CodeValidation, "a framework with this name already exists")
			}
			return err
		}
		for i, ch := range chunks {
			if err := q.InsertFrameworkChunk(ctx, InsertFrameworkChunkParams{
				FrameworkID:    id,
				ChunkIndex:     int32(i),
				SectionTitle:   ch.SectionTitle,
				Content:        ch.Content,
				DifficultyHint: ch.DifficultyHint,
				Keywords:       nonNilStrings(ch.Keywords),
			}); err != nil {
				return err
			}
		}
		row, err := q.GetSystemFrameworkByID(ctx, id)
		if err != nil {
			return err
		}
		savedChunks, _ := q.ListFrameworkChunks(ctx, id)
		outChunks := make([]domain.FrameworkChunk, 0, len(savedChunks))
		for _, c := range savedChunks {
			outChunks = append(outChunks, domain.FrameworkChunk{
				ID:             c.ID,
				FrameworkID:    c.FrameworkID,
				ChunkIndex:     c.ChunkIndex,
				SectionTitle:   c.SectionTitle,
				Content:        c.Content,
				DifficultyHint: c.DifficultyHint,
				Keywords:       nonNilStrings(c.Keywords),
			})
		}
		created = domain.ClassificationFramework{
			ID:          row.ID,
			Slug:        row.Slug,
			Name:        row.Name,
			Description: row.Description,
			SourceURL:   row.SourceUrl,
			RawContent:  row.RawContent,
			IsDefault:   row.IsDefault,
			IsActive:    row.IsActive,
			ChunkCount:  row.ChunkCount,
			Chunks:      outChunks,
			CreatedAt:   row.CreatedAt.Time,
			UpdatedAt:   row.UpdatedAt.Time,
		}
		return nil
	})
	if err != nil {
		return domain.ClassificationFramework{}, persistenceError(err)
	}
	return created, nil
}

func (r *Repository) UpdateSystemFramework(ctx context.Context, id uuid.UUID, slug string, in domain.UpsertFrameworkInput, chunks []domain.FrameworkChunk) (domain.ClassificationFramework, error) {
	var updated domain.ClassificationFramework
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if in.IsDefault {
			if err := q.ClearSystemDefaultFrameworks(ctx); err != nil {
				return err
			}
		}
		n, err := q.UpdateSystemFramework(ctx, UpdateSystemFrameworkParams{
			ID:          id,
			Slug:        slug,
			Name:        in.Name,
			Description: in.Description,
			SourceUrl:   in.SourceURL,
			RawContent:  in.RawContent,
			IsActive:    in.IsActive,
		})
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolation {
				return apperror.New(apperror.CodeValidation, "a framework with this name already exists")
			}
			return err
		}
		if n == 0 {
			return apperror.New(apperror.CodeValidation, "classification framework not found")
		}
		if in.IsDefault {
			if _, err := q.SetSystemFrameworkDefault(ctx, id); err != nil {
				return err
			}
		}
		if err := q.DeleteFrameworkChunks(ctx, id); err != nil {
			return err
		}
		for i, ch := range chunks {
			if err := q.InsertFrameworkChunk(ctx, InsertFrameworkChunkParams{
				FrameworkID:    id,
				ChunkIndex:     int32(i),
				SectionTitle:   ch.SectionTitle,
				Content:        ch.Content,
				DifficultyHint: ch.DifficultyHint,
				Keywords:       nonNilStrings(ch.Keywords),
			}); err != nil {
				return err
			}
		}
		row, err := q.GetSystemFrameworkByID(ctx, id)
		if err != nil {
			return err
		}
		savedChunks, _ := q.ListFrameworkChunks(ctx, id)
		outChunks := make([]domain.FrameworkChunk, 0, len(savedChunks))
		for _, c := range savedChunks {
			outChunks = append(outChunks, domain.FrameworkChunk{
				ID:             c.ID,
				FrameworkID:    c.FrameworkID,
				ChunkIndex:     c.ChunkIndex,
				SectionTitle:   c.SectionTitle,
				Content:        c.Content,
				DifficultyHint: c.DifficultyHint,
				Keywords:       nonNilStrings(c.Keywords),
			})
		}
		updated = domain.ClassificationFramework{
			ID:          row.ID,
			Slug:        row.Slug,
			Name:        row.Name,
			Description: row.Description,
			SourceURL:   row.SourceUrl,
			RawContent:  row.RawContent,
			IsDefault:   row.IsDefault,
			IsActive:    row.IsActive,
			ChunkCount:  row.ChunkCount,
			Chunks:      outChunks,
			CreatedAt:   row.CreatedAt.Time,
			UpdatedAt:   row.UpdatedAt.Time,
		}
		return nil
	})
	if err != nil {
		return domain.ClassificationFramework{}, persistenceError(err)
	}
	return updated, nil
}

func (r *Repository) SetSystemFrameworkDefault(ctx context.Context, id uuid.UUID) error {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if err := q.ClearSystemDefaultFrameworks(ctx); err != nil {
			return err
		}
		n, err := q.SetSystemFrameworkDefault(ctx, id)
		if err != nil {
			return err
		}
		if n == 0 {
			return apperror.New(apperror.CodeValidation, "classification framework not found")
		}
		return nil
	})
	return persistenceError(err)
}

func (r *Repository) DeleteSystemFramework(ctx context.Context, id uuid.UUID) error {
	n, err := r.queries.DeleteSystemFramework(ctx, id)
	if err != nil {
		return persistenceError(err)
	}
	if n == 0 {
		return apperror.New(apperror.CodeValidation, "classification framework not found")
	}
	return nil
}
