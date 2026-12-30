// Package repository implements PostgreSQL persistence for the private reusable Question Bank (WS-1A).
package repository

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	pgUniqueViolation = "23505"
	activeHashIndex   = "idx_reusable_questions_owner_active_hash"
)

// Repository owns transactional access to public.reusable_questions.
type Repository struct {
	lshOff  bool
	pool    *pgxpool.Pool
	queries *Queries
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool, queries: New(pool)}
}

func ownerLockKey(ownerID uuid.UUID) string {
	return "reusable_qbank:" + ownerID.String()
}

func nonNilStrings(in []string) []string {
	if in == nil {
		return []string{}
	}
	return in
}

func nonNilUUIDs(in []uuid.UUID) []uuid.UUID {
	if in == nil {
		return []uuid.UUID{}
	}
	return in
}

func timePtr(ts pgtype.Timestamptz) *time.Time {
	if !ts.Valid {
		return nil
	}
	t := ts.Time
	return &t
}

type questionRow struct {
	ID             uuid.UUID
	SourceType     string
	Content        string
	Tags           []string
	TopicID        *uuid.UUID
	TopicName      *string
	TopicPath      *string
	LevelID        *uuid.UUID
	LevelName      *string
	Difficulty     *string
	QuestionType   *string
	RubricID       *uuid.UUID
	RubricName     *string
	ExpectedAnswer *string
	IsActive       bool
	ImportCount    int32
	LastImportedAt pgtype.Timestamptz
	CreatedAt      pgtype.Timestamptz
	UpdatedAt      pgtype.Timestamptz
	RubricUsable   bool
}

func (row questionRow) toDomain() domain.Question {
	rubricNeedsUpdate := !row.RubricUsable
	answerMissing := !domain.ExpectedAnswerValid(row.ExpectedAnswer)
	return domain.Question{
		ID:                row.ID,
		SourceType:        row.SourceType,
		Content:           row.Content,
		Tags:              nonNilStrings(row.Tags),
		TopicID:           row.TopicID,
		TopicName:         row.TopicName,
		TopicPath:         row.TopicPath,
		LevelID:           row.LevelID,
		LevelName:         row.LevelName,
		Difficulty:        row.Difficulty,
		QuestionType:      row.QuestionType,
		RubricID:          row.RubricID,
		RubricName:        row.RubricName,
		ExpectedAnswer:    row.ExpectedAnswer,
		IsActive:          row.IsActive,
		RubricNeedsUpdate: rubricNeedsUpdate,
		AnswerMissing:     answerMissing,
		ReadyForImport:    row.IsActive && !rubricNeedsUpdate && !answerMissing,
		ImportCount:       row.ImportCount,
		LastImportedAt:    timePtr(row.LastImportedAt),
		CreatedAt:         row.CreatedAt.Time,
		UpdatedAt:         row.UpdatedAt.Time,
	}
}

func existingFromActiveRow(row GetActiveByNormalizedHashRow) domain.ExistingSummary {
	return domain.ExistingSummary{
		ID:             row.ID,
		Content:        row.Content,
		RubricID:       row.RubricID,
		ExpectedAnswer: row.ExpectedAnswer,
		Tags:           nonNilStrings(row.Tags),
		LevelID:        row.LevelID,
		Difficulty:     row.Difficulty,
		UpdatedAt:      row.UpdatedAt.Time,
	}
}

func (r *Repository) ownerMaxCapacity(ctx context.Context, q *Queries, ownerID uuid.UUID) (int, error) {
	limit, err := q.GetOwnerQuestionBankLimit(ctx, GetOwnerQuestionBankLimitParams{
		OwnerID:      ownerID,
		DefaultLimit: domain.MaxActiveQuestions,
	})
	if err != nil {
		return 0, err
	}
	return int(limit), nil
}

func mapSummary(row GetOwnerSummaryRow, maxCapacity int) domain.Summary {
	return domain.Summary{
		ActiveCount:         row.ActiveCount,
		ArchivedCount:       row.ArchivedCount,
		NeedsAttentionCount: row.NeedsAttentionCount,
		MaxCapacity:         maxCapacity,
	}
}

func isActiveHashUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolation && pgErr.ConstraintName == activeHashIndex
}

func persistenceError(err error) error {
	if err == nil {
		return nil
	}
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return err
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.New(apperror.CodeReusableQuestionNotFound, "question not found")
	}
	return apperror.Wrap(apperror.CodeInternal, "could not access question bank", err)
}

// List returns paginated, filtered Bank questions plus single-request owner summary counts.
func (r *Repository) List(ctx context.Context, ownerID uuid.UUID, query domain.ListQuery) (domain.ListResult, error) {
	var searchPattern *string
	if query.Search != "" {
		p := "%" + questiontext.EscapeLike(query.Search) + "%"
		searchPattern = &p
	}
	var difficulty *string
	if query.Difficulty != "" {
		d := query.Difficulty
		difficulty = &d
	}
	var questionType *string
	if query.QuestionType != "" {
		qt := query.QuestionType
		questionType = &qt
	}
	var topicPath *string
	if query.TopicPath != "" {
		tp := query.TopicPath
		topicPath = &tp
	}
	tags := nonNilStrings(query.Tags)
	metricIDs := nonNilUUIDs(query.MetricIDs)

	total, err := r.queries.CountReusableQuestions(ctx, CountReusableQuestionsParams{
		OwnerID:        ownerID,
		Status:         query.Status,
		MaxAnswerRunes: domain.MaxExpectedAnswerRunes,
		MaxAnswerWords: domain.MaxExpectedAnswerWords,
		ReadyOnly:      query.ReadyOnly,
		SearchPattern:  searchPattern,
		Tags:           tags,
		TopicPath:      topicPath,
		LevelID:        query.LevelID,
		Difficulty:     difficulty,
		QuestionType:   questionType,
		RubricID:       query.RubricID,
		MetricIds:      metricIDs,
	})
	if err != nil {
		return domain.ListResult{}, persistenceError(err)
	}

	rows, err := r.queries.ListReusableQuestions(ctx, ListReusableQuestionsParams{
		OwnerID:        ownerID,
		Status:         query.Status,
		MaxAnswerRunes: domain.MaxExpectedAnswerRunes,
		MaxAnswerWords: domain.MaxExpectedAnswerWords,
		ReadyOnly:      query.ReadyOnly,
		SearchPattern:  searchPattern,
		Tags:           tags,
		TopicPath:      topicPath,
		LevelID:        query.LevelID,
		Difficulty:     difficulty,
		QuestionType:   questionType,
		RubricID:       query.RubricID,
		MetricIds:      metricIDs,
		SortBy:         query.Sort,
		PageLimit:      query.Limit,
		PageOffset:     query.Offset,
	})
	if err != nil {
		return domain.ListResult{}, persistenceError(err)
	}

	summaryRow, err := r.queries.GetOwnerSummary(ctx, GetOwnerSummaryParams{
		OwnerID:        ownerID,
		MaxAnswerRunes: domain.MaxExpectedAnswerRunes,
		MaxAnswerWords: domain.MaxExpectedAnswerWords,
	})
	if err != nil {
		return domain.ListResult{}, persistenceError(err)
	}

	maxCapacity, err := r.ownerMaxCapacity(ctx, r.queries, ownerID)
	if err != nil {
		return domain.ListResult{}, persistenceError(err)
	}

	items := make([]domain.Question, 0, len(rows))
	for _, row := range rows {
		items = append(items, questionRow(row).toDomain())
	}
	return domain.ListResult{
		Items: items,
		Pagination: response.Pagination{
			Limit:  query.Limit,
			Offset: query.Offset,
			Total:  total,
		},
		Summary: mapSummary(summaryRow, maxCapacity),
	}, nil
}

// ListTags returns distinct normalized tags across the owner's active Question Bank items.
func (r *Repository) ListTags(ctx context.Context, ownerID uuid.UUID) ([]string, error) {
	tags, err := r.queries.ListOwnerTags(ctx, ownerID)
	if err != nil {
		return nil, persistenceError(err)
	}
	return nonNilStrings(tags), nil
}

// ListTopics returns the 4-tier System + Recruiter custom taxonomy with recursive active question counts.
func (r *Repository) ListTopics(ctx context.Context, ownerID uuid.UUID) ([]domain.Topic, error) {
	rows, err := r.queries.ListTopicsForOwner(ctx, ownerID)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.Topic, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.Topic{
			ID:            row.ID,
			ParentID:      row.ParentID,
			Depth:         row.Depth,
			Slug:          row.Slug,
			Name:          row.Name,
			Path:          row.Path,
			IsCustom:      row.IsCustom,
			QuestionCount: row.QuestionCount,
		})
	}
	return out, nil
}

// CreateCustomSubtopic creates a Recruiter-scoped topic: a root topic (depth 1) when parentID is nil,
// or a subtopic under an existing system or own topic, up to 8 levels deep.
func (r *Repository) CreateCustomSubtopic(ctx context.Context, ownerID uuid.UUID, parentID *uuid.UUID, name, slug string) (domain.Topic, error) {
	var depth int16 = 1
	fullPath := "/" + slug
	if parentID != nil {
		parent, err := r.queries.GetTopicForOwner(ctx, GetTopicForOwnerParams{ID: *parentID, OwnerID: ownerID})
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.Topic{}, apperror.New(apperror.CodeValidation, "parent topic not found")
		}
		if err != nil {
			return domain.Topic{}, persistenceError(err)
		}
		if parent.Depth >= 8 {
			return domain.Topic{}, apperror.New(apperror.CodeQuestionTopicDepthLimit, "topics can be nested at most 8 levels deep")
		}
		depth = parent.Depth + 1
		fullPath = parent.Path + "/" + slug
	}
	exists, err := r.queries.TopicPathExistsForOwner(ctx, TopicPathExistsForOwnerParams{
		Path:    fullPath,
		OwnerID: ownerID,
	})
	if err != nil {
		return domain.Topic{}, persistenceError(err)
	}
	if exists {
		return domain.Topic{}, apperror.New(apperror.CodeValidation, "a topic with this name already exists here").WithFields(apperror.Field("name", apperror.ReasonDuplicate))
	}
	row, err := r.queries.InsertCustomSubtopic(ctx, InsertCustomSubtopicParams{
		ParentID: parentID,
		OwnerID:  ownerID,
		Depth:    depth,
		Slug:     slug,
		Name:     name,
		Path:     fullPath,
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolation {
			return domain.Topic{}, apperror.New(apperror.CodeValidation, "a topic with this name already exists here").WithFields(apperror.Field("name", apperror.ReasonDuplicate))
		}
		return domain.Topic{}, persistenceError(err)
	}
	return domain.Topic{
		ID:       row.ID,
		ParentID: row.ParentID,
		Depth:    row.Depth,
		Slug:     row.Slug,
		Name:     row.Name,
		Path:     row.Path,
		IsCustom: row.IsCustom,
	}, nil
}

// ListActiveForSemanticCheck returns recent active Bank items for Layer 4 scoped semantic deduplication.
func (r *Repository) ListActiveForSemanticCheck(ctx context.Context, ownerID uuid.UUID, limit int32) ([]domain.ExistingSummary, error) {
	rows, err := r.queries.ListActiveBankForSemanticCheck(ctx, ListActiveBankForSemanticCheckParams{
		OwnerID:        ownerID,
		CandidateLimit: limit,
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.ExistingSummary, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.ExistingSummary{
			ID:             row.ID,
			Content:        row.Content,
			RubricID:       row.RubricID,
			ExpectedAnswer: row.ExpectedAnswer,
			Tags:           nonNilStrings(row.Tags),
			TopicID:        row.TopicID,
			TopicName:      row.TopicName,
			TopicPath:      row.TopicPath,
			LevelID:        row.LevelID,
			Difficulty:     row.Difficulty,
			QuestionType:   row.QuestionType,
			UpdatedAt:      row.UpdatedAt.Time,
		})
	}
	return out, nil
}

// ListSystemTopics returns all canonical System taxonomy nodes for Admin management.
func (r *Repository) ListSystemTopics(ctx context.Context) ([]domain.Topic, error) {
	rows, err := r.queries.ListSystemTopics(ctx)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.Topic, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.Topic{
			ID:            row.ID,
			ParentID:      row.ParentID,
			Depth:         row.Depth,
			Slug:          row.Slug,
			Name:          row.Name,
			Path:          row.Path,
			IsCustom:      false,
			QuestionCount: row.QuestionCount,
		})
	}
	return out, nil
}

// CreateSystemTopic creates a root Topic (parentID == nil) or a nested Subtopic at any depth up to 6.
func (r *Repository) CreateSystemTopic(ctx context.Context, parentID *uuid.UUID, name, slug string) (domain.Topic, error) {
	var depth int16 = 1
	path := "/" + slug
	if parentID != nil {
		parent, err := r.queries.GetSystemTopic(ctx, *parentID)
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.Topic{}, apperror.New(apperror.CodeValidation, "parent topic not found")
		}
		if err != nil {
			return domain.Topic{}, persistenceError(err)
		}
		if parent.Depth >= 6 {
			return domain.Topic{}, apperror.New(apperror.CodeQuestionTopicDepthLimit, "maximum taxonomy nesting depth (6) reached")
		}
		depth = parent.Depth + 1
		path = parent.Path + "/" + slug
	}
	row, err := r.queries.InsertSystemTopic(ctx, InsertSystemTopicParams{
		ParentID: parentID,
		Depth:    depth,
		Slug:     slug,
		Name:     name,
		Path:     path,
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolation {
			return domain.Topic{}, apperror.New(apperror.CodeValidation, "a topic with this name already exists here")
		}
		return domain.Topic{}, persistenceError(err)
	}
	return domain.Topic{
		ID:       row.ID,
		ParentID: row.ParentID,
		Depth:    row.Depth,
		Slug:     row.Slug,
		Name:     row.Name,
		Path:     row.Path,
	}, nil
}

// UpdateSystemTopic renames a System topic and cascades path updates to its child categories.
func (r *Repository) UpdateSystemTopic(ctx context.Context, id uuid.UUID, name, slug string) (domain.Topic, error) {
	var out domain.Topic
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		current, err := q.GetSystemTopic(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperror.New(apperror.CodeReusableQuestionNotFound, "topic not found")
		}
		if err != nil {
			return err
		}
		newPath := "/" + slug
		if current.ParentID != nil {
			parent, err := q.GetSystemTopic(ctx, *current.ParentID)
			if err != nil {
				return err
			}
			newPath = parent.Path + "/" + slug
		}
		updated, err := q.UpdateSystemTopic(ctx, UpdateSystemTopicParams{
			ID:   id,
			Name: name,
			Slug: slug,
			Path: newPath,
		})
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolation {
				return apperror.New(apperror.CodeValidation, "a topic with this name already exists here")
			}
			return err
		}
		if current.Path != newPath {
			if err := q.UpdateSystemTopicChildPaths(ctx, UpdateSystemTopicChildPathsParams{
				OldPrefix: current.Path,
				NewPrefix: newPath,
			}); err != nil {
				return err
			}
		}
		out = domain.Topic{
			ID:       updated.ID,
			ParentID: updated.ParentID,
			Depth:    updated.Depth,
			Slug:     updated.Slug,
			Name:     updated.Name,
			Path:     updated.Path,
		}
		return nil
	})
	if err != nil {
		return domain.Topic{}, persistenceError(err)
	}
	return out, nil
}

// DeleteSystemTopic deletes a System topic and its entire subtree (preserving questions via ON DELETE SET NULL).
func (r *Repository) DeleteSystemTopic(ctx context.Context, id uuid.UUID) error {
	current, err := r.queries.GetSystemTopic(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.New(apperror.CodeReusableQuestionNotFound, "topic not found")
	}
	if err != nil {
		return persistenceError(err)
	}
	n, err := r.queries.DeleteSystemTopicSubtree(ctx, DeleteSystemTopicSubtreeParams{
		ID:         id,
		PathPrefix: current.Path,
	})
	if err != nil {
		return persistenceError(err)
	}
	if n == 0 {
		return apperror.New(apperror.CodeReusableQuestionNotFound, "topic not found")
	}
	return nil
}

// Summary returns the owner's active/archived/needs-attention counts.
func (r *Repository) Summary(ctx context.Context, ownerID uuid.UUID) (domain.Summary, error) {
	row, err := r.queries.GetOwnerSummary(ctx, GetOwnerSummaryParams{
		OwnerID:        ownerID,
		MaxAnswerRunes: domain.MaxExpectedAnswerRunes,
		MaxAnswerWords: domain.MaxExpectedAnswerWords,
	})
	if err != nil {
		return domain.Summary{}, persistenceError(err)
	}
	maxCapacity, err := r.ownerMaxCapacity(ctx, r.queries, ownerID)
	if err != nil {
		return domain.Summary{}, persistenceError(err)
	}
	return mapSummary(row, maxCapacity), nil
}

// CapacitySummary is the part of Summary a save preview shows: how many active questions the owner has and the
// capacity. The full Summary also counts archived questions and questions needing attention, which reads every
// row of the owner (about half a second at a million questions); the active count alone is an index-only count.
func (r *Repository) CapacitySummary(ctx context.Context, ownerID uuid.UUID) (domain.Summary, error) {
	var active int64
	if err := r.pool.QueryRow(ctx, `SELECT count(*) FROM public.reusable_questions WHERE owner_id = $1 AND is_active`, ownerID).Scan(&active); err != nil {
		return domain.Summary{}, persistenceError(err)
	}
	maxCapacity, err := r.ownerMaxCapacity(ctx, r.queries, ownerID)
	if err != nil {
		return domain.Summary{}, persistenceError(err)
	}
	return domain.Summary{ActiveCount: active, MaxCapacity: maxCapacity}, nil
}

// FindExactActive looks up an active question matching normalizedHash for preview classification.
func (r *Repository) FindExactActive(ctx context.Context, ownerID uuid.UUID, normalizedHash string) (*domain.ExistingSummary, error) {
	row, err := r.queries.GetActiveByNormalizedHash(ctx, GetActiveByNormalizedHashParams{
		OwnerID:        ownerID,
		NormalizedHash: normalizedHash,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, persistenceError(err)
	}
	summary := existingFromActiveRow(row)
	return &summary, nil
}

// FindNearDuplicateCandidates runs the ranked GIN pre-filter returning up to MaxNearDupCandidates active items.
func (r *Repository) FindNearDuplicateCandidates(ctx context.Context, ownerID uuid.UUID, tokens []string) ([]domain.NearDupCandidate, error) {
	if len(tokens) == 0 {
		return nil, nil
	}
	rows, err := r.queries.FindNearDuplicateCandidates(ctx, FindNearDuplicateCandidatesParams{
		OwnerID:        ownerID,
		Tokens:         tokens,
		CandidateLimit: domain.MaxNearDupCandidates,
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.NearDupCandidate, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.NearDupCandidate{
			Existing: domain.ExistingSummary{
				ID:             row.ID,
				Content:        row.Content,
				RubricID:       row.RubricID,
				ExpectedAnswer: row.ExpectedAnswer,
				Tags:           nonNilStrings(row.Tags),
				LevelID:        row.LevelID,
				Difficulty:     row.Difficulty,
				UpdatedAt:      row.UpdatedAt.Time,
			},
			SearchTokens: nonNilStrings(row.SearchTokens),
		})
	}
	return out, nil
}

// Create atomically inserts a new reusable question under the Global Lock Hierarchy:
// 2. pg_advisory_xact_lock(owner) -> 3. rubrics (FOR SHARE) -> 4. reusable_questions.
func (r *Repository) Create(ctx context.Context, ownerID uuid.UUID, in domain.CreateInput) (domain.Question, error) {
	var created domain.Question
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if err := q.LockOwnerBank(ctx, ownerLockKey(ownerID)); err != nil {
			return err
		}
		if in.RubricID != nil {
			usable, err := q.LockUsableRubrics(ctx, LockUsableRubricsParams{
				RubricIds: []uuid.UUID{*in.RubricID},
				OwnerID:   ownerID,
			})
			if err != nil {
				return err
			}
			if len(usable) == 0 {
				return apperror.New(apperror.CodeRubricNotFound, "scoring guide not found")
			}
		}
		if in.LevelID != nil {
			exists, err := q.LevelExists(ctx, LevelExistsParams{ID: *in.LevelID, OwnerID: ownerID})
			if err != nil {
				return err
			}
			if !exists {
				return apperror.New(apperror.CodeValidation, "invalid seniority level")
			}
		}
		if in.TopicID != nil {
			if _, err := q.GetTopicForOwner(ctx, GetTopicForOwnerParams{
				ID:      *in.TopicID,
				OwnerID: ownerID,
			}); errors.Is(err, pgx.ErrNoRows) {
				return apperror.New(apperror.CodeValidation, "topic not found")
			} else if err != nil {
				return err
			}
		}

		if existing, err := q.GetActiveByNormalizedHash(ctx, GetActiveByNormalizedHashParams{
			OwnerID:        ownerID,
			NormalizedHash: in.NormalizedHash,
		}); err == nil {
			return apperror.New(apperror.CodeQuestionBankDuplicateActive, "an identical active question already exists in your Question Bank").
				WithDetails(domain.DuplicateConflictDetails{
					Existing:        existingFromActiveRow(existing),
					SimilarityScore: 1.0,
				})
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		if !in.AllowSimilar && len(in.SearchTokens) > 0 {
			candidates, err := q.FindNearDuplicateCandidates(ctx, FindNearDuplicateCandidatesParams{
				OwnerID:        ownerID,
				Tokens:         in.SearchTokens,
				CandidateLimit: domain.MaxNearDupCandidates,
			})
			if err != nil {
				return err
			}
			if match, score, found := bestNearDuplicate(in.SearchTokens, candidates); found {
				return apperror.New(apperror.CodeQuestionBankSimilarFound, "a similar active question already exists in your Question Bank").
					WithDetails(domain.DuplicateConflictDetails{
						Existing:        match,
						SimilarityScore: score,
					})
			}
		}

		activeCount, err := q.CountActiveByOwner(ctx, ownerID)
		if err != nil {
			return err
		}
		maxCapacity, err := r.ownerMaxCapacity(ctx, q, ownerID)
		if err != nil {
			return err
		}
		if activeCount >= int64(maxCapacity) {
			return apperror.New(apperror.CodeQuestionBankCapacityReached, "question bank capacity limit reached").
				WithDetails(domain.CapacityConflictDetails{
					ActiveCount:    activeCount,
					MaxCapacity:    maxCapacity,
					RemainingSlots: max(0, int64(maxCapacity)-activeCount),
					RequestedNew:   1,
				})
		}

		id, err := q.InsertReusableQuestion(ctx, InsertReusableQuestionParams{
			OwnerID:        ownerID,
			SourceType:     domain.SourceManual,
			Content:        in.Content,
			NormalizedHash: in.NormalizedHash,
			SearchTokens:   nonNilStrings(in.SearchTokens),
			Tags:           nonNilStrings(in.Tags),
			TopicID:        in.TopicID,
			LevelID:        in.LevelID,
			Difficulty:     in.Difficulty,
			QuestionType:   in.QuestionType,
			RubricID:       in.RubricID,
			ExpectedAnswer: in.ExpectedAnswer,
		})
		if err != nil {
			if isActiveHashUniqueViolation(err) {
				return apperror.New(apperror.CodeQuestionBankDuplicateActive, "an identical active question already exists in your Question Bank")
			}
			return err
		}
		row, err := q.GetReusableQuestionByID(ctx, GetReusableQuestionByIDParams{ID: id, OwnerID: ownerID})
		if err != nil {
			return err
		}
		created = questionRow(row).toDomain()
		return nil
	})
	if err != nil {
		return domain.Question{}, persistenceError(err)
	}
	return created, nil
}

// Update applies Edit, Archive, or Restore under the Global Lock Hierarchy and enforces:
//   - optimistic concurrency via expected_updated_at (409 QUESTION_BANK_STALE)
//   - archived content/metadata edit refusal (409 QUESTION_BANK_ARCHIVED)
//   - idempotent archive no-op (200 OK without bumping updated_at)
//   - restore capacity limit (409 QUESTION_BANK_CAPACITY_REACHED) & exact-hash conflict (409 QUESTION_BANK_DUPLICATE_ACTIVE)
func (r *Repository) Update(ctx context.Context, ownerID, id uuid.UUID, patch domain.UpdatePatch) (domain.Question, error) {
	var updated domain.Question
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if err := q.LockOwnerBank(ctx, ownerLockKey(ownerID)); err != nil {
			return err
		}
		if patch.SetRubric && patch.RubricID != nil {
			usable, err := q.LockUsableRubrics(ctx, LockUsableRubricsParams{
				RubricIds: []uuid.UUID{*patch.RubricID},
				OwnerID:   ownerID,
			})
			if err != nil {
				return err
			}
			if len(usable) == 0 {
				return apperror.New(apperror.CodeRubricNotFound, "scoring guide not found")
			}
		}
		if patch.SetLevel && patch.LevelID != nil {
			exists, err := q.LevelExists(ctx, LevelExistsParams{ID: *patch.LevelID, OwnerID: ownerID})
			if err != nil {
				return err
			}
			if !exists {
				return apperror.New(apperror.CodeValidation, "invalid seniority level")
			}
		}
		if patch.SetTopic && patch.TopicID != nil {
			if _, err := q.GetTopicForOwner(ctx, GetTopicForOwnerParams{
				ID:      *patch.TopicID,
				OwnerID: ownerID,
			}); errors.Is(err, pgx.ErrNoRows) {
				return apperror.New(apperror.CodeValidation, "topic not found")
			} else if err != nil {
				return err
			}
		}

		locked, err := q.LockReusableQuestionForUpdate(ctx, LockReusableQuestionForUpdateParams{
			ID:      id,
			OwnerID: ownerID,
		})
		if err != nil {
			return err
		}
		if !locked.UpdatedAt.Time.Equal(patch.ExpectedUpdatedAt) {
			return apperror.New(apperror.CodeQuestionBankStale, "question was modified by another request; reload and retry")
		}

		// Archived state transitions.
		if !locked.IsActive {
			if patch.HasContentOrMetadataChanges() {
				return apperror.New(apperror.CodeQuestionBankArchived, "restore this archived question before editing it")
			}
			if patch.IsActive != nil && !*patch.IsActive {
				// Idempotent archive no-op: return current state without bumping updated_at.
				row, err := q.GetReusableQuestionByID(ctx, GetReusableQuestionByIDParams{ID: id, OwnerID: ownerID})
				if err != nil {
					return err
				}
				updated = questionRow(row).toDomain()
				return nil
			}
			if patch.IsActive == nil {
				return apperror.New(apperror.CodeQuestionBankArchived, "restore this archived question before editing it")
			}
			// Restore (false -> true): enforce capacity cap and active-hash uniqueness.
			activeCount, err := q.CountActiveByOwner(ctx, ownerID)
			if err != nil {
				return err
			}
			maxCapacity, err := r.ownerMaxCapacity(ctx, q, ownerID)
			if err != nil {
				return err
			}
			if activeCount >= int64(maxCapacity) {
				return apperror.New(apperror.CodeQuestionBankCapacityReached, "question bank capacity limit reached").
					WithDetails(domain.CapacityConflictDetails{
						ActiveCount:    activeCount,
						MaxCapacity:    maxCapacity,
						RemainingSlots: max(0, int64(maxCapacity)-activeCount),
						RequestedNew:   1,
					})
			}
			if existing, err := q.GetActiveByNormalizedHash(ctx, GetActiveByNormalizedHashParams{
				OwnerID:        ownerID,
				NormalizedHash: locked.NormalizedHash,
				ExcludeID:      &id,
			}); err == nil {
				return apperror.New(apperror.CodeQuestionBankDuplicateActive, "an identical active question already exists in your Question Bank").
					WithDetails(domain.DuplicateConflictDetails{
						Existing:        existingFromActiveRow(existing),
						SimilarityScore: 1.0,
					})
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		} else if patch.IsActive != nil && *patch.IsActive && !patch.HasContentOrMetadataChanges() {
			// Already active with no other changes: idempotent no-op.
			row, err := q.GetReusableQuestionByID(ctx, GetReusableQuestionByIDParams{ID: id, OwnerID: ownerID})
			if err != nil {
				return err
			}
			updated = questionRow(row).toDomain()
			return nil
		}

		nextContent := locked.Content
		nextHash := locked.NormalizedHash
		nextTokens := nonNilStrings(locked.SearchTokens)
		if patch.Content != nil {
			nextContent = *patch.Content
			nextHash = *patch.NormalizedHash
			nextTokens = nonNilStrings(patch.SearchTokens)
		}
		nextTags := nonNilStrings(locked.Tags)
		if patch.SetTags {
			nextTags = nonNilStrings(patch.Tags)
		}
		nextTopic := locked.TopicID
		if patch.SetTopic {
			nextTopic = patch.TopicID
		}
		nextLevel := locked.LevelID
		if patch.SetLevel {
			nextLevel = patch.LevelID
		}
		nextDifficulty := locked.Difficulty
		if patch.SetDifficulty {
			nextDifficulty = patch.Difficulty
		}
		nextQuestionType := locked.QuestionType
		if patch.SetQuestionType {
			nextQuestionType = patch.QuestionType
		}
		nextRubric := locked.RubricID
		if patch.SetRubric {
			nextRubric = patch.RubricID
		}
		nextAnswer := locked.ExpectedAnswer
		if patch.SetExpectedAnswer {
			nextAnswer = patch.ExpectedAnswer
		}
		nextActive := locked.IsActive
		if patch.IsActive != nil {
			nextActive = *patch.IsActive
		}

		// Exact-hash collision check when editing content on an active item (near-dup check is intentionally skipped on edit).
		if nextActive && patch.Content != nil && nextHash != locked.NormalizedHash {
			if existing, err := q.GetActiveByNormalizedHash(ctx, GetActiveByNormalizedHashParams{
				OwnerID:        ownerID,
				NormalizedHash: nextHash,
				ExcludeID:      &id,
			}); err == nil {
				return apperror.New(apperror.CodeQuestionBankDuplicateActive, "an identical active question already exists in your Question Bank").
					WithDetails(domain.DuplicateConflictDetails{
						Existing:        existingFromActiveRow(existing),
						SimilarityScore: 1.0,
					})
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}

		if err := q.UpdateReusableQuestion(ctx, UpdateReusableQuestionParams{
			ID:             id,
			OwnerID:        ownerID,
			Content:        nextContent,
			NormalizedHash: nextHash,
			SearchTokens:   nextTokens,
			Tags:           nextTags,
			TopicID:        nextTopic,
			LevelID:        nextLevel,
			Difficulty:     nextDifficulty,
			QuestionType:   nextQuestionType,
			RubricID:       nextRubric,
			ExpectedAnswer: nextAnswer,
			IsActive:       nextActive,
		}); err != nil {
			if isActiveHashUniqueViolation(err) {
				return apperror.New(apperror.CodeQuestionBankDuplicateActive, "an identical active question already exists in your Question Bank")
			}
			return err
		}

		row, err := q.GetReusableQuestionByID(ctx, GetReusableQuestionByIDParams{ID: id, OwnerID: ownerID})
		if err != nil {
			return err
		}
		updated = questionRow(row).toDomain()
		return nil
	})
	if err != nil {
		return domain.Question{}, persistenceError(err)
	}
	return updated, nil
}

// Delete permanently deletes one of the owner's questions, active or archived. Labels, history, links and
// previews go with it (ON DELETE CASCADE); posting questions imported from it keep their own copy.
func (r *Repository) Delete(ctx context.Context, ownerID, id uuid.UUID) error {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if err := q.LockOwnerBank(ctx, ownerLockKey(ownerID)); err != nil {
			return err
		}
		if _, err := q.LockReusableQuestionForUpdate(ctx, LockReusableQuestionForUpdateParams{
			ID:      id,
			OwnerID: ownerID,
		}); err != nil {
			return err
		}
		deleted, err := q.DeleteReusableQuestion(ctx, DeleteReusableQuestionParams{
			ID:      id,
			OwnerID: ownerID,
		})
		if err != nil {
			return err
		}
		if deleted == 0 {
			return apperror.New(apperror.CodeReusableQuestionNotFound, "question not found")
		}
		return nil
	})
	return persistenceError(err)
}

// ReadPostingSourceQuestions authoritatively reads the requested core_questions and JD level_id
// from an owned Job Posting (any posting status allowed).
func (r *Repository) ReadPostingSourceQuestions(ctx context.Context, ownerID, postingID uuid.UUID, coreIDs []uuid.UUID) (map[uuid.UUID]domain.PostingSourceQuestion, error) {
	posting, err := r.queries.GetOwnedPostingJD(ctx, GetOwnedPostingJDParams{
		PostingID: postingID,
		OwnerID:   ownerID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperror.New(apperror.CodeJobPostingNotFound, "job posting not found")
	}
	if err != nil {
		return nil, persistenceError(err)
	}
	rows, err := r.queries.ListPostingCoreQuestionsByIDs(ctx, ListPostingCoreQuestionsByIDsParams{
		JdID:    posting.JdID,
		Ids:     coreIDs,
		OwnerID: ownerID,
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make(map[uuid.UUID]domain.PostingSourceQuestion, len(rows))
	for _, row := range rows {
		out[row.ID] = domain.PostingSourceQuestion{
			CoreQuestionID: row.ID,
			Content:        row.Content,
			RubricID:       row.RubricID,
			RubricName:     row.RubricName,
			RubricUsable:   row.RubricUsable,
			ExpectedAnswer: row.ExpectedAnswer,
			LevelID:        posting.LevelID,
			Difficulty:     row.Difficulty,
		}
	}
	return out, nil
}

// BulkSaveConfirm atomically persists confirmed posting-to-bank decisions under the Global Lock Hierarchy:
// authoritative posting read -> 2. owner advisory lock -> 3. LockUsableRubrics -> 4. reusable_questions FOR UPDATE.
func (r *Repository) BulkSaveConfirm(ctx context.Context, ownerID uuid.UUID, in domain.BulkSaveConfirmInput) (domain.BulkSaveConfirmResult, error) {
	var result domain.BulkSaveConfirmResult
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)

		// Authoritative read of posting & source questions.
		posting, err := q.GetOwnedPostingJD(ctx, GetOwnedPostingJDParams{
			PostingID: in.PostingID,
			OwnerID:   ownerID,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperror.New(apperror.CodeJobPostingNotFound, "job posting not found")
		}
		if err != nil {
			return err
		}
		coreIDs := make([]uuid.UUID, 0, len(in.Items))
		levelSet := make(map[uuid.UUID]struct{})
		topicSet := make(map[uuid.UUID]struct{})
		targetIDs := make([]uuid.UUID, 0)
		for _, item := range in.Items {
			coreIDs = append(coreIDs, item.CoreQuestionID)
			if item.HasLevelID && item.LevelID != nil {
				levelSet[*item.LevelID] = struct{}{}
			}
			if item.HasTopicID && item.TopicID != nil {
				topicSet[*item.TopicID] = struct{}{}
			}
			if (item.Action == domain.ActionReplaceOld || item.Action == domain.ActionMergeTags) && item.TargetID != nil {
				targetIDs = append(targetIDs, *item.TargetID)
			}
		}
		sourceRows, err := q.ListPostingCoreQuestionsByIDs(ctx, ListPostingCoreQuestionsByIDsParams{
			JdID:    posting.JdID,
			Ids:     coreIDs,
			OwnerID: ownerID,
		})
		if err != nil {
			return err
		}
		sources := make(map[uuid.UUID]ListPostingCoreQuestionsByIDsRow, len(sourceRows))
		rubricSet := make(map[uuid.UUID]struct{})
		for _, row := range sourceRows {
			sources[row.ID] = row
			if row.RubricID != nil {
				rubricSet[*row.RubricID] = struct{}{}
			}
		}
		for _, item := range in.Items {
			if _, ok := sources[item.CoreQuestionID]; !ok {
				return apperror.New(apperror.CodeCoreQuestionNotFound, "one or more selected questions do not belong to this job posting")
			}
		}
		for levelID := range levelSet {
			exists, err := q.LevelExists(ctx, LevelExistsParams{ID: levelID, OwnerID: ownerID})
			if err != nil {
				return err
			}
			if !exists {
				return apperror.New(apperror.CodeValidation, "invalid seniority level")
			}
		}
		for topicID := range topicSet {
			if _, err := q.GetTopicForOwner(ctx, GetTopicForOwnerParams{
				ID:      topicID,
				OwnerID: ownerID,
			}); errors.Is(err, pgx.ErrNoRows) {
				return apperror.New(apperror.CodeValidation, "topic not found")
			} else if err != nil {
				return err
			}
		}

		// Step 2: Owner advisory lock.
		if err := q.LockOwnerBank(ctx, ownerLockKey(ownerID)); err != nil {
			return err
		}

		// Step 3: Lock usable rubrics in deterministic ID order FOR SHARE.
		usableRubrics := make(map[uuid.UUID]struct{}, len(rubricSet))
		if len(rubricSet) > 0 {
			rubricIDs := make([]uuid.UUID, 0, len(rubricSet))
			for id := range rubricSet {
				rubricIDs = append(rubricIDs, id)
			}
			slices.SortFunc(rubricIDs, func(a, b uuid.UUID) int { return compareUUID(a, b) })
			lockedRubrics, err := q.LockUsableRubrics(ctx, LockUsableRubricsParams{
				RubricIds: rubricIDs,
				OwnerID:   ownerID,
			})
			if err != nil {
				return err
			}
			for _, id := range lockedRubrics {
				usableRubrics[id] = struct{}{}
			}
		}

		// Step 4: Lock replace_old targets in deterministic ID order FOR UPDATE.
		lockedTargets := make(map[uuid.UUID]LockReusableQuestionsByIDsForUpdateRow, len(targetIDs))
		if len(targetIDs) > 0 {
			rows, err := q.LockReusableQuestionsByIDsForUpdate(ctx, LockReusableQuestionsByIDsForUpdateParams{
				OwnerID: ownerID,
				Ids:     targetIDs,
			})
			if err != nil {
				return err
			}
			for _, row := range rows {
				lockedTargets[row.ID] = row
			}
		}

		activeCount, err := q.CountActiveByOwner(ctx, ownerID)
		if err != nil {
			return err
		}
		maxCapacity, err := r.ownerMaxCapacity(ctx, q, ownerID)
		if err != nil {
			return err
		}
		// Atomic upfront capacity guard: only ActionSaveNew consumes new slots (replace_old, merge_tags, skip do not).
		requestedNew := 0
		for _, item := range in.Items {
			if item.Action == domain.ActionSaveNew {
				requestedNew++
			}
		}
		remainingSlots := max(0, int64(maxCapacity)-activeCount)
		if int64(requestedNew) > remainingSlots {
			return apperror.New(apperror.CodeQuestionBankCapacityReached, "question bank capacity limit exceeded").
				WithDetails(domain.CapacityConflictDetails{
					ActiveCount:    activeCount,
					MaxCapacity:    maxCapacity,
					RemainingSlots: remainingSlots,
					RequestedNew:   requestedNew,
				})
		}

		outcomes := make([]domain.BulkSaveOutcome, 0, len(in.Items))
		var savedCount, replacedCount, mergedCount, skippedCount, failedCount int

		for _, item := range in.Items {
			src := sources[item.CoreQuestionID]
			switch item.Action {
			case domain.ActionSkip:
				skippedCount++
				outcomes = append(outcomes, domain.BulkSaveOutcome{
					CoreQuestionID: item.CoreQuestionID,
					Status:         domain.OutcomeSkippedDuplicate,
				})

			case domain.ActionSaveNew:
				content := strings.TrimSpace(textsafe.SanitizeOutput(src.Content))
				if content == "" || utf8.RuneCountInString(content) > domain.MaxQuestionRunes || textsafe.LooksLikeInjection(content) {
					return apperror.New(apperror.CodeValidation, "question content contains invalid or disallowed instructions")
				}
				var answer *string
				if src.ExpectedAnswer != nil {
					cleanAnswer := strings.TrimSpace(textsafe.SanitizeOutput(*src.ExpectedAnswer))
					if cleanAnswer != "" {
						if textsafe.LooksLikeInjection(cleanAnswer) {
							return apperror.New(apperror.CodeValidation, "expected_answer contains disallowed instructions")
						}
						answer = &cleanAnswer
					}
				}
				if src.RubricID == nil || !hasUUID(usableRubrics, *src.RubricID) || !domain.ExpectedAnswerValid(answer) {
					failedCount++
					outcomes = append(outcomes, domain.BulkSaveOutcome{
						CoreQuestionID: item.CoreQuestionID,
						Status:         domain.OutcomeFailedInvalidRubric,
					})
					continue
				}
				hash := questiontext.NormalizedHash(content)
				if _, err := q.GetActiveByNormalizedHash(ctx, GetActiveByNormalizedHashParams{
					OwnerID:        ownerID,
					NormalizedHash: hash,
				}); err == nil {
					failedCount++
					outcomes = append(outcomes, domain.BulkSaveOutcome{
						CoreQuestionID: item.CoreQuestionID,
						Status:         domain.OutcomeFailedDuplicateConflict,
					})
					continue
				} else if !errors.Is(err, pgx.ErrNoRows) {
					return err
				}
				if activeCount >= int64(maxCapacity) {
					skippedCount++
					outcomes = append(outcomes, domain.BulkSaveOutcome{
						CoreQuestionID: item.CoreQuestionID,
						Status:         domain.OutcomeSkippedCapacityLimit,
					})
					continue
				}
				levelID := posting.LevelID
				if item.HasLevelID {
					levelID = item.LevelID
				}
				sub, err := tx.Begin(ctx)
				if err != nil {
					return err
				}
				newID, err := q.WithTx(sub).InsertReusableQuestion(ctx, InsertReusableQuestionParams{
					OwnerID:        ownerID,
					SourceType:     domain.SourceJobPosting,
					Content:        content,
					NormalizedHash: hash,
					SearchTokens:   questiontext.SortedTokens(content),
					Tags:           nonNilStrings(item.Tags),
					TopicID:        item.TopicID,
					LevelID:        levelID,
					Difficulty:     item.Difficulty,
					QuestionType:   item.QuestionType,
					RubricID:       src.RubricID,
					ExpectedAnswer: answer,
				})
				if err != nil {
					_ = sub.Rollback(ctx)
					if isActiveHashUniqueViolation(err) {
						failedCount++
						outcomes = append(outcomes, domain.BulkSaveOutcome{
							CoreQuestionID: item.CoreQuestionID,
							Status:         domain.OutcomeFailedDuplicateConflict,
						})
						continue
					}
					return err
				}
				if err := sub.Commit(ctx); err != nil {
					return err
				}
				activeCount++
				savedCount++
				outcomes = append(outcomes, domain.BulkSaveOutcome{
					CoreQuestionID: item.CoreQuestionID,
					Status:         domain.OutcomeSaved,
					QuestionID:     &newID,
				})

			case domain.ActionReplaceOld:
				target, ok := lockedTargets[*item.TargetID]
				if !ok || !target.IsActive || !target.UpdatedAt.Time.Equal(*item.ExpectedUpdatedAt) {
					failedCount++
					outcomes = append(outcomes, domain.BulkSaveOutcome{
						CoreQuestionID: item.CoreQuestionID,
						Status:         domain.OutcomeFailedStale,
					})
					continue
				}
				content := strings.TrimSpace(textsafe.SanitizeOutput(src.Content))
				if content == "" || utf8.RuneCountInString(content) > domain.MaxQuestionRunes || textsafe.LooksLikeInjection(content) {
					return apperror.New(apperror.CodeValidation, "question content contains invalid or disallowed instructions")
				}
				var answer *string
				if src.ExpectedAnswer != nil {
					cleanAnswer := strings.TrimSpace(textsafe.SanitizeOutput(*src.ExpectedAnswer))
					if cleanAnswer != "" {
						if textsafe.LooksLikeInjection(cleanAnswer) {
							return apperror.New(apperror.CodeValidation, "expected_answer contains disallowed instructions")
						}
						answer = &cleanAnswer
					}
				}
				if src.RubricID == nil || !hasUUID(usableRubrics, *src.RubricID) || !domain.ExpectedAnswerValid(answer) {
					failedCount++
					outcomes = append(outcomes, domain.BulkSaveOutcome{
						CoreQuestionID: item.CoreQuestionID,
						Status:         domain.OutcomeFailedInvalidRubric,
					})
					continue
				}
				hash := questiontext.NormalizedHash(content)
				if _, err := q.GetActiveByNormalizedHash(ctx, GetActiveByNormalizedHashParams{
					OwnerID:        ownerID,
					NormalizedHash: hash,
					ExcludeID:      &target.ID,
				}); err == nil {
					failedCount++
					outcomes = append(outcomes, domain.BulkSaveOutcome{
						CoreQuestionID: item.CoreQuestionID,
						Status:         domain.OutcomeFailedDuplicateConflict,
					})
					continue
				} else if !errors.Is(err, pgx.ErrNoRows) {
					return err
				}

				mergedTags := questiontext.MergeTags(nonNilStrings(target.Tags), nonNilStrings(item.Tags))
				nextLevel := target.LevelID
				if item.HasLevelID && item.LevelID != nil {
					nextLevel = item.LevelID
				}
				nextDifficulty := target.Difficulty
				if item.HasDifficulty && item.Difficulty != nil {
					nextDifficulty = item.Difficulty
				}
				nextQuestionType := target.QuestionType
				if item.HasQuestionType && item.QuestionType != nil {
					nextQuestionType = item.QuestionType
				}
				nextTopic := target.TopicID
				if item.HasTopicID && item.TopicID != nil {
					nextTopic = item.TopicID
				}

				sub, err := tx.Begin(ctx)
				if err != nil {
					return err
				}
				if err := q.WithTx(sub).UpdateReusableQuestion(ctx, UpdateReusableQuestionParams{
					ID:             target.ID,
					OwnerID:        ownerID,
					Content:        content,
					NormalizedHash: hash,
					SearchTokens:   questiontext.SortedTokens(content),
					Tags:           mergedTags,
					TopicID:        nextTopic,
					LevelID:        nextLevel,
					Difficulty:     nextDifficulty,
					QuestionType:   nextQuestionType,
					RubricID:       src.RubricID,
					ExpectedAnswer: answer,
					IsActive:       true,
				}); err != nil {
					_ = sub.Rollback(ctx)
					if isActiveHashUniqueViolation(err) {
						failedCount++
						outcomes = append(outcomes, domain.BulkSaveOutcome{
							CoreQuestionID: item.CoreQuestionID,
							Status:         domain.OutcomeFailedDuplicateConflict,
						})
						continue
					}
					return err
				}
				if err := sub.Commit(ctx); err != nil {
					return err
				}
				replacedCount++
				targetID := target.ID
				outcomes = append(outcomes, domain.BulkSaveOutcome{
					CoreQuestionID: item.CoreQuestionID,
					Status:         domain.OutcomeReplaced,
					QuestionID:     &targetID,
				})

			case domain.ActionMergeTags:
				target, ok := lockedTargets[*item.TargetID]
				if !ok || !target.IsActive || !target.UpdatedAt.Time.Equal(*item.ExpectedUpdatedAt) {
					failedCount++
					outcomes = append(outcomes, domain.BulkSaveOutcome{
						CoreQuestionID: item.CoreQuestionID,
						Status:         domain.OutcomeFailedStale,
					})
					continue
				}
				mergedTags := questiontext.MergeTags(nonNilStrings(target.Tags), nonNilStrings(item.Tags))
				nextTopic := target.TopicID
				if item.HasTopicID && item.TopicID != nil {
					nextTopic = item.TopicID
				}
				nextDifficulty := target.Difficulty
				if item.HasDifficulty && item.Difficulty != nil && nextDifficulty == nil {
					nextDifficulty = item.Difficulty
				}
				nextQuestionType := target.QuestionType
				if item.HasQuestionType && item.QuestionType != nil && nextQuestionType == nil {
					nextQuestionType = item.QuestionType
				}
				if err := q.UpdateReusableQuestion(ctx, UpdateReusableQuestionParams{
					ID:             target.ID,
					OwnerID:        ownerID,
					Content:        target.Content,
					NormalizedHash: target.NormalizedHash,
					SearchTokens:   nonNilStrings(target.SearchTokens),
					Tags:           mergedTags,
					TopicID:        nextTopic,
					LevelID:        target.LevelID,
					Difficulty:     nextDifficulty,
					QuestionType:   nextQuestionType,
					RubricID:       target.RubricID,
					ExpectedAnswer: target.ExpectedAnswer,
					IsActive:       true,
				}); err != nil {
					return err
				}
				mergedCount++
				targetID := target.ID
				outcomes = append(outcomes, domain.BulkSaveOutcome{
					CoreQuestionID: item.CoreQuestionID,
					Status:         domain.OutcomeMerged,
					QuestionID:     &targetID,
				})
			}
		}

		summaryRow, err := q.GetOwnerSummary(ctx, GetOwnerSummaryParams{
			OwnerID:        ownerID,
			MaxAnswerRunes: domain.MaxExpectedAnswerRunes,
			MaxAnswerWords: domain.MaxExpectedAnswerWords,
		})
		if err != nil {
			return err
		}
		result = domain.BulkSaveConfirmResult{
			Outcomes:      outcomes,
			SavedCount:    savedCount,
			ReplacedCount: replacedCount,
			MergedCount:   mergedCount,
			SkippedCount:  skippedCount,
			FailedCount:   failedCount,
			Summary:       mapSummary(summaryRow, maxCapacity),
		}
		return nil
	})
	if err != nil {
		return domain.BulkSaveConfirmResult{}, persistenceError(err)
	}
	return result, nil
}

func bestNearDuplicate(tokens []string, candidates []FindNearDuplicateCandidatesRow) (domain.ExistingSummary, float64, bool) {
	a := questiontext.TokenSet(tokens)
	var best domain.ExistingSummary
	var bestScore float64
	found := false
	for _, cand := range candidates {
		ok, score := questiontext.NearDuplicate(a, questiontext.TokenSet(cand.SearchTokens), questiontext.DefaultNearDupThreshold)
		if ok && (!found || score > bestScore) {
			found = true
			bestScore = score
			best = domain.ExistingSummary{
				ID:             cand.ID,
				Content:        cand.Content,
				RubricID:       cand.RubricID,
				ExpectedAnswer: cand.ExpectedAnswer,
				Tags:           nonNilStrings(cand.Tags),
				LevelID:        cand.LevelID,
				Difficulty:     cand.Difficulty,
				UpdatedAt:      cand.UpdatedAt.Time,
			}
		}
	}
	return best, bestScore, found
}

func hasUUID(set map[uuid.UUID]struct{}, id uuid.UUID) bool {
	_, ok := set[id]
	return ok
}

func compareUUID(a, b uuid.UUID) int {
	for i := range a {
		if a[i] < b[i] {
			return -1
		}
		if a[i] > b[i] {
			return 1
		}
	}
	return 0
}

// FindExactActiveBatch resolves every normalized hash in one round trip and returns the active match per hash.
func (r *Repository) FindExactActiveBatch(ctx context.Context, ownerID uuid.UUID, hashes []string) (map[string]domain.ExistingSummary, error) {
	out := make(map[string]domain.ExistingSummary, len(hashes))
	if len(hashes) == 0 {
		return out, nil
	}
	rows, err := r.queries.FindActiveByHashes(ctx, FindActiveByHashesParams{OwnerID: ownerID, Hashes: hashes})
	if err != nil {
		return nil, persistenceError(err)
	}
	for _, row := range rows {
		out[row.NormalizedHash] = domain.ExistingSummary{
			ID:             row.ID,
			Content:        row.Content,
			RubricID:       row.RubricID,
			ExpectedAnswer: row.ExpectedAnswer,
			Tags:           nonNilStrings(row.Tags),
			LevelID:        row.LevelID,
			Difficulty:     row.Difficulty,
			UpdatedAt:      row.UpdatedAt.Time,
		}
	}
	return out, nil
}

// FindNearDuplicateCandidatesBatch returns, for each token set (same index), the top lexical candidates
// from the owner's active Bank using a single round trip for the whole batch.
func (r *Repository) FindNearDuplicateCandidatesBatch(ctx context.Context, ownerID uuid.UUID, tokenSets [][]string) ([][]domain.NearDupCandidate, error) {
	out := make([][]domain.NearDupCandidate, len(tokenSets))
	if len(tokenSets) == 0 {
		return out, nil
	}
	payload := make([][]string, len(tokenSets))
	for i, tokens := range tokenSets {
		payload[i] = nonNilStrings(tokens)
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, persistenceError(err)
	}
	rows, err := r.queries.FindNearDuplicateCandidatesBatch(ctx, FindNearDuplicateCandidatesBatchParams{
		OwnerID:        ownerID,
		Items:          raw,
		CandidateLimit: domain.MaxNearDupCandidates,
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	for _, row := range rows {
		idx := int(row.Idx)
		if idx < 0 || idx >= len(out) {
			continue
		}
		out[idx] = append(out[idx], domain.NearDupCandidate{
			Existing: domain.ExistingSummary{
				ID:             row.ID,
				Content:        row.Content,
				RubricID:       row.RubricID,
				ExpectedAnswer: row.ExpectedAnswer,
				Tags:           nonNilStrings(row.Tags),
				LevelID:        row.LevelID,
				Difficulty:     row.Difficulty,
				UpdatedAt:      row.UpdatedAt.Time,
			},
			SearchTokens: nonNilStrings(row.SearchTokens),
		})
	}
	return out, nil
}

// RenameCustomTopic renames one of the owner's own topics. The path (and so every child path) is unchanged.
func (r *Repository) RenameCustomTopic(ctx context.Context, ownerID, id uuid.UUID, name string) (domain.Topic, error) {
	row, err := r.queries.RenameCustomTopic(ctx, RenameCustomTopicParams{ID: id, OwnerID: ownerID, Name: name})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Topic{}, apperror.New(apperror.CodeValidation, "topic not found or not yours to change")
	}
	if err != nil {
		return domain.Topic{}, persistenceError(err)
	}
	return domain.Topic{ID: row.ID, ParentID: row.ParentID, Depth: row.Depth, Slug: row.Slug, Name: row.Name, Path: row.Path, IsCustom: true}, nil
}

// DeleteCustomTopic removes one of the owner's own topics when nothing hangs under it.
func (r *Repository) DeleteCustomTopic(ctx context.Context, ownerID, id uuid.UUID) error {
	use, err := r.queries.CountCustomTopicUse(ctx, id)
	if err != nil {
		return persistenceError(err)
	}
	if use.Children > 0 {
		return apperror.New(apperror.CodeValidation, "move or delete the sub-topics first")
	}
	if use.Questions > 0 {
		return apperror.New(apperror.CodeValidation, "questions still use this topic; change their topic first")
	}
	n, err := r.queries.DeleteCustomTopic(ctx, DeleteCustomTopicParams{ID: id, OwnerID: ownerID})
	if err != nil {
		return persistenceError(err)
	}
	if n == 0 {
		return apperror.New(apperror.CodeValidation, "topic not found or not yours to change")
	}
	return nil
}
