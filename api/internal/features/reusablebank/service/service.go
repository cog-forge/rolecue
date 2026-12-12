// Package service implements the business rules, validation, sanitization, and duplicate classification
// for the private reusable Question Bank (WS-1A).
package service

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Repository is the persistence boundary required by Service.
type Repository interface {
	List(ctx context.Context, ownerID uuid.UUID, query domain.ListQuery) (domain.ListResult, error)
	ListTags(ctx context.Context, ownerID uuid.UUID) ([]string, error)
	ListTopics(ctx context.Context, ownerID uuid.UUID) ([]domain.Topic, error)
	CreateCustomSubtopic(ctx context.Context, ownerID, parentID uuid.UUID, name, slug string) (domain.Topic, error)
	ListActiveForSemanticCheck(ctx context.Context, ownerID uuid.UUID, limit int32) ([]domain.ExistingSummary, error)
	ListSystemTopics(ctx context.Context) ([]domain.Topic, error)
	CreateSystemTopic(ctx context.Context, parentID *uuid.UUID, name, slug string) (domain.Topic, error)
	UpdateSystemTopic(ctx context.Context, id uuid.UUID, name, slug string) (domain.Topic, error)
	DeleteSystemTopic(ctx context.Context, id uuid.UUID) error
	ListActiveFrameworksForOwner(ctx context.Context, ownerID uuid.UUID) ([]domain.ClassificationFramework, error)
	ListSystemFrameworks(ctx context.Context) ([]domain.ClassificationFramework, error)
	ResolveFrameworkForOwner(ctx context.Context, ownerID uuid.UUID, frameworkID *uuid.UUID) (*domain.ClassificationFramework, error)
	RetrieveFrameworkChunks(ctx context.Context, frameworkID uuid.UUID, queryText string, topK int32) ([]domain.FrameworkChunk, error)
	CreateSystemFramework(ctx context.Context, slug string, in domain.UpsertFrameworkInput, chunks []domain.FrameworkChunk) (domain.ClassificationFramework, error)
	UpdateSystemFramework(ctx context.Context, id uuid.UUID, slug string, in domain.UpsertFrameworkInput, chunks []domain.FrameworkChunk) (domain.ClassificationFramework, error)
	SetSystemFrameworkDefault(ctx context.Context, id uuid.UUID) error
	DeleteSystemFramework(ctx context.Context, id uuid.UUID) error
	Summary(ctx context.Context, ownerID uuid.UUID) (domain.Summary, error)
	FindExactActive(ctx context.Context, ownerID uuid.UUID, normalizedHash string) (*domain.ExistingSummary, error)
	FindNearDuplicateCandidates(ctx context.Context, ownerID uuid.UUID, tokens []string) ([]domain.NearDupCandidate, error)
	Create(ctx context.Context, ownerID uuid.UUID, in domain.CreateInput) (domain.Question, error)
	Update(ctx context.Context, ownerID, id uuid.UUID, patch domain.UpdatePatch) (domain.Question, error)
	DeleteArchived(ctx context.Context, ownerID, id uuid.UUID) error
	ReadPostingSourceQuestions(ctx context.Context, ownerID, postingID uuid.UUID, coreIDs []uuid.UUID) (map[uuid.UUID]domain.PostingSourceQuestion, error)
	BulkSaveConfirm(ctx context.Context, ownerID uuid.UUID, in domain.BulkSaveConfirmInput) (domain.BulkSaveConfirmResult, error)
}

type BankClassifier interface {
	ClassifyAndCheck(ctx context.Context, candidates []ai.BankClassifyCandidate, topics []domain.Topic, existing []domain.ExistingSummary, framework *domain.ClassificationFramework, retrievedChunks []domain.FrameworkChunk) (map[uuid.UUID]ai.BankClassifyResult, error)
}

type Service struct {
	repo       Repository
	classifier BankClassifier
}

func NewService(repo Repository) *Service {
	return &Service{repo: repo}
}

func (s *Service) SetClassifier(c BankClassifier) { s.classifier = c }

func invalid(msg string) error {
	return apperror.New(apperror.CodeValidation, msg)
}

func requireRecruiter(role string) error {
	if role != "recruiter" {
		return apperror.New(apperror.CodeForbidden, "recruiter access required")
	}
	return nil
}

// List returns paginated, filtered Bank items with owner summary counts.
func (s *Service) List(ctx context.Context, ownerID uuid.UUID, role string, query domain.ListQuery) (domain.ListResult, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.ListResult{}, err
	}
	q, err := normalizeListQuery(query)
	if err != nil {
		return domain.ListResult{}, err
	}
	return s.repo.List(ctx, ownerID, q)
}

// ListTags returns distinct normalized tags across the owner's active Question Bank.
func (s *Service) ListTags(ctx context.Context, ownerID uuid.UUID, role string) ([]string, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	return s.repo.ListTags(ctx, ownerID)
}

// ListTopics returns the 4-tier System + Recruiter custom taxonomy with recursive active question counts.
func (s *Service) ListTopics(ctx context.Context, ownerID uuid.UUID, role string) ([]domain.Topic, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	return s.repo.ListTopics(ctx, ownerID)
}

// CreateCustomSubtopic creates a Recruiter-scoped Level 4 Subtopic under an existing Level 3 Technology node.
func (s *Service) CreateCustomSubtopic(ctx context.Context, ownerID uuid.UUID, role string, parentID uuid.UUID, name string) (domain.Topic, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Topic{}, err
	}
	if parentID == uuid.Nil {
		return domain.Topic{}, invalid("parent_id is required")
	}
	cleanName := strings.TrimSpace(textsafe.SanitizeOutput(name))
	if cleanName == "" || utf8.RuneCountInString(cleanName) > 80 {
		return domain.Topic{}, invalid("subtopic name must be 1 to 80 characters")
	}
	slug := slugifyTopic(cleanName)
	if slug == "" {
		return domain.Topic{}, invalid("subtopic name must contain letters or digits")
	}
	return s.repo.CreateCustomSubtopic(ctx, ownerID, parentID, cleanName, slug)
}

func requireAdmin(role string) error {
	if role != "admin" {
		return apperror.New(apperror.CodeForbidden, "administrator access required")
	}
	return nil
}

func (s *Service) AdminListTopics(ctx context.Context, role string) ([]domain.Topic, error) {
	if err := requireAdmin(role); err != nil {
		return nil, err
	}
	return s.repo.ListSystemTopics(ctx)
}

func (s *Service) AdminCreateTopic(ctx context.Context, role string, parentID *uuid.UUID, name string) (domain.Topic, error) {
	if err := requireAdmin(role); err != nil {
		return domain.Topic{}, err
	}
	cleanName := strings.TrimSpace(textsafe.SanitizeOutput(name))
	if cleanName == "" || utf8.RuneCountInString(cleanName) > 80 {
		return domain.Topic{}, invalid("topic name must be 1 to 80 characters")
	}
	slug := slugifyTopic(cleanName)
	if slug == "" {
		return domain.Topic{}, invalid("topic name must contain letters or digits")
	}
	return s.repo.CreateSystemTopic(ctx, parentID, cleanName, slug)
}

func (s *Service) AdminUpdateTopic(ctx context.Context, role string, id uuid.UUID, name string) (domain.Topic, error) {
	if err := requireAdmin(role); err != nil {
		return domain.Topic{}, err
	}
	cleanName := strings.TrimSpace(textsafe.SanitizeOutput(name))
	if cleanName == "" || utf8.RuneCountInString(cleanName) > 80 {
		return domain.Topic{}, invalid("topic name must be 1 to 80 characters")
	}
	slug := slugifyTopic(cleanName)
	if slug == "" {
		return domain.Topic{}, invalid("topic name must contain letters or digits")
	}
	return s.repo.UpdateSystemTopic(ctx, id, cleanName, slug)
}

func (s *Service) AdminDeleteTopic(ctx context.Context, role string, id uuid.UUID) error {
	if err := requireAdmin(role); err != nil {
		return err
	}
	return s.repo.DeleteSystemTopic(ctx, id)
}

func slugifyTopic(name string) string {
	var b strings.Builder
	prevDash := false
	for _, r := range strings.ToLower(name) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	return strings.Trim(b.String(), "-")
}

// Create validates, sanitizes, and inserts a new private Question Bank template.
func (s *Service) Create(ctx context.Context, ownerID uuid.UUID, role string, in domain.CreateInput) (domain.Question, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Question{}, err
	}
	content, err := validateContent(in.Content)
	if err != nil {
		return domain.Question{}, err
	}
	tags, err := validateTags(in.Tags)
	if err != nil {
		return domain.Question{}, err
	}
	difficulty, err := validateDifficulty(in.Difficulty)
	if err != nil {
		return domain.Question{}, err
	}
	questionType, err := validateQuestionType(in.QuestionType)
	if err != nil {
		return domain.Question{}, err
	}
	answer, err := validateOptionalExpectedAnswer(in.ExpectedAnswer)
	if err != nil {
		return domain.Question{}, err
	}

	normalized := domain.CreateInput{
		Content:        content,
		NormalizedHash: questiontext.NormalizedHash(content),
		SearchTokens:   questiontext.SortedTokens(content),
		Tags:           tags,
		TopicID:        in.TopicID,
		LevelID:        in.LevelID,
		Difficulty:     difficulty,
		QuestionType:   questionType,
		RubricID:       in.RubricID,
		ExpectedAnswer: answer,
		AllowSimilar:   in.AllowSimilar,
	}
	created, err := s.repo.Create(ctx, ownerID, normalized)
	if err != nil {
		return domain.Question{}, err
	}
	logger.FromContext(ctx).Info("reusable question created",
		logger.Op("reusablebank.create"),
		logger.String("owner_id", ownerID.String()),
		logger.String("question_id", created.ID.String()),
	)
	return created, nil
}

// Update validates and applies an edit, archive, or restore mutation.
func (s *Service) Update(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, patch domain.UpdatePatch) (domain.Question, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Question{}, err
	}
	if patch.ExpectedUpdatedAt.IsZero() {
		return domain.Question{}, invalid("expected_updated_at is required")
	}
	if !patch.HasContentOrMetadataChanges() && patch.IsActive == nil {
		return domain.Question{}, invalid("at least one field must be provided")
	}
	if patch.Content != nil {
		content, err := validateContent(*patch.Content)
		if err != nil {
			return domain.Question{}, err
		}
		hash := questiontext.NormalizedHash(content)
		patch.Content = &content
		patch.NormalizedHash = &hash
		patch.SearchTokens = questiontext.SortedTokens(content)
	}
	if patch.SetTags {
		tags, err := validateTags(patch.Tags)
		if err != nil {
			return domain.Question{}, err
		}
		patch.Tags = tags
	}
	if patch.SetDifficulty {
		diff, err := validateDifficulty(patch.Difficulty)
		if err != nil {
			return domain.Question{}, err
		}
		patch.Difficulty = diff
	}
	if patch.SetQuestionType {
		qt, err := validateQuestionType(patch.QuestionType)
		if err != nil {
			return domain.Question{}, err
		}
		patch.QuestionType = qt
	}
	if patch.SetExpectedAnswer {
		ans, err := validateOptionalExpectedAnswer(patch.ExpectedAnswer)
		if err != nil {
			return domain.Question{}, err
		}
		patch.ExpectedAnswer = ans
	}

	updated, err := s.repo.Update(ctx, ownerID, id, patch)
	if err != nil {
		return domain.Question{}, err
	}
	state := "active"
	if !updated.IsActive {
		state = "archived"
	}
	logger.FromContext(ctx).Info("reusable question updated",
		logger.Op("reusablebank.update"),
		logger.String("owner_id", ownerID.String()),
		logger.String("question_id", updated.ID.String()),
		logger.String("state", state),
	)
	return updated, nil
}

// Delete permanently removes an archived reusable question.
func (s *Service) Delete(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	if err := s.repo.DeleteArchived(ctx, ownerID, id); err != nil {
		return err
	}
	logger.FromContext(ctx).Info("reusable question deleted",
		logger.Op("reusablebank.delete"),
		logger.String("owner_id", ownerID.String()),
		logger.String("question_id", id.String()),
	)
	return nil
}

// BulkSavePreview reads authoritative posting questions and classifies each item into
// new, exact_duplicate, or similar against BOTH the owner's active Bank AND earlier items in the batch.
func (s *Service) BulkSavePreview(ctx context.Context, ownerID uuid.UUID, role string, in domain.BulkSavePreviewInput) (domain.BulkSavePreviewResult, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.BulkSavePreviewResult{}, err
	}
	if in.PostingID == uuid.Nil {
		return domain.BulkSavePreviewResult{}, invalid("posting_id is required")
	}
	if len(in.CoreQuestionIDs) == 0 || len(in.CoreQuestionIDs) > domain.MaxBulkSaveItems {
		return domain.BulkSavePreviewResult{}, invalid("core_question_ids must contain 1 to 50 items")
	}
	seenIDs := make(map[uuid.UUID]struct{}, len(in.CoreQuestionIDs))
	for _, id := range in.CoreQuestionIDs {
		if id == uuid.Nil {
			return domain.BulkSavePreviewResult{}, invalid("invalid core_question_id")
		}
		if _, dup := seenIDs[id]; dup {
			return domain.BulkSavePreviewResult{}, invalid("duplicate core_question_id in request")
		}
		seenIDs[id] = struct{}{}
	}
	defaultTags, err := validateTags(in.Tags)
	if err != nil {
		return domain.BulkSavePreviewResult{}, err
	}
	defaultDifficulty, err := validateDifficulty(in.Difficulty)
	if err != nil {
		return domain.BulkSavePreviewResult{}, err
	}

	sources, err := s.repo.ReadPostingSourceQuestions(ctx, ownerID, in.PostingID, in.CoreQuestionIDs)
	if err != nil {
		return domain.BulkSavePreviewResult{}, err
	}
	for _, id := range in.CoreQuestionIDs {
		src, ok := sources[id]
		if !ok {
			return domain.BulkSavePreviewResult{}, apperror.New(apperror.CodeCoreQuestionNotFound, "one or more selected questions do not belong to this job posting")
		}
		if _, err := validateContent(src.Content); err != nil {
			return domain.BulkSavePreviewResult{}, err
		}
		if !src.RubricUsable || !domain.ExpectedAnswerValid(src.ExpectedAnswer) {
			return domain.BulkSavePreviewResult{}, apperror.New(apperror.CodeGradingConfigIncomplete, "only complete questions with an active scoring guide and valid reference answer can be saved to the Question Bank")
		}
		if src.ExpectedAnswer != nil && textsafe.LooksLikeInjection(*src.ExpectedAnswer) {
			return domain.BulkSavePreviewResult{}, invalid("expected answer contains unsafe instructions")
		}
	}

	type batchEntry struct {
		coreID uuid.UUID
		hash   string
		tokens map[string]struct{}
	}
	seenBatch := make([]batchEntry, 0, len(in.CoreQuestionIDs))
	items := make([]domain.BulkSavePreviewItem, 0, len(in.CoreQuestionIDs))

	for _, id := range in.CoreQuestionIDs {
		src := sources[id]
		hash := questiontext.NormalizedHash(src.Content)
		sortedTokens := questiontext.SortedTokens(src.Content)
		tokenSet := questiontext.TokenSet(sortedTokens)
		// A difficulty chosen for the whole save wins; otherwise each question keeps its own step (KAN-412).
		difficulty := defaultDifficulty
		if difficulty == nil && src.Difficulty != "" {
			own := src.Difficulty
			difficulty = &own
		}

		preview := domain.BulkSavePreviewItem{
			CoreQuestionID: src.CoreQuestionID,
			Content:        src.Content,
			RubricID:       src.RubricID,
			RubricName:     src.RubricName,
			ExpectedAnswer: src.ExpectedAnswer,
			LevelID:        src.LevelID,
			Tags:           append([]string{}, defaultTags...),
			Difficulty:     difficulty,
			Status:         domain.MatchNew,
		}

		// 1. Check active Bank exact match first (O(1) hash lookup).
		exact, err := s.repo.FindExactActive(ctx, ownerID, hash)
		if err != nil {
			return domain.BulkSavePreviewResult{}, err
		}
		if exact != nil {
			preview.Status = domain.MatchExactDuplicate
			preview.MatchLayer = "exact"
			preview.SimilarityScore = 1.0
			preview.Existing = exact
		} else {
			// 2. Check earlier items in the same batch for exact hash match.
			batchExactFound := false
			for _, earlier := range seenBatch {
				if earlier.hash == hash {
					earlierID := earlier.coreID
					preview.Status = domain.MatchExactDuplicate
					preview.MatchLayer = "exact"
					preview.SimilarityScore = 1.0
					preview.DuplicateOfCoreQuestionID = &earlierID
					batchExactFound = true
					break
				}
			}
			if !batchExactFound {
				// 3. Check active Bank ranked GIN candidates + Go Jaccard.
				var bestScore float64
				var bestBank *domain.ExistingSummary
				var bestBatchID *uuid.UUID

				candidates, err := s.repo.FindNearDuplicateCandidates(ctx, ownerID, sortedTokens)
				if err != nil {
					return domain.BulkSavePreviewResult{}, err
				}
				for _, cand := range candidates {
					ok, score := questiontext.NearDuplicate(tokenSet, questiontext.TokenSet(cand.SearchTokens), questiontext.DefaultNearDupThreshold)
					if ok && score > bestScore {
						bestScore = score
						existingCopy := cand.Existing
						bestBank = &existingCopy
					}
				}
				// 4. Also check earlier items in the same batch for near duplicates.
				for _, earlier := range seenBatch {
					ok, score := questiontext.NearDuplicate(tokenSet, earlier.tokens, questiontext.DefaultNearDupThreshold)
					if ok && score > bestScore {
						bestScore = score
						bestBank = nil
						earlierID := earlier.coreID
						bestBatchID = &earlierID
					}
				}
				if bestBank != nil {
					preview.Status = domain.MatchSimilar
					preview.MatchLayer = "lexical"
					preview.SimilarityScore = bestScore
					preview.Existing = bestBank
				} else if bestBatchID != nil {
					preview.Status = domain.MatchSimilar
					preview.MatchLayer = "lexical"
					preview.SimilarityScore = bestScore
					preview.DuplicateOfCoreQuestionID = bestBatchID
				}
			}
		}

		seenBatch = append(seenBatch, batchEntry{coreID: id, hash: hash, tokens: tokenSet})
		items = append(items, preview)
	}

	// Layer 4: Scoped Semantic Duplicate Check only (Topic, Question Type, and Difficulty remain manual so Recruiters classify intentionally).
	// Degrades gracefully on AI errors/timeouts per BR-10.
	topics, _ := s.repo.ListTopics(ctx, ownerID)
	if s.classifier != nil && len(items) > 0 {
		existingForSemantic, _ := s.repo.ListActiveForSemanticCheck(ctx, ownerID, 40)
		existingMap := make(map[uuid.UUID]domain.ExistingSummary, len(existingForSemantic))
		for _, e := range existingForSemantic {
			existingMap[e.ID] = e
		}
		aiCandidates := make([]ai.BankClassifyCandidate, 0, len(items))
		for _, item := range items {
			aiCandidates = append(aiCandidates, ai.BankClassifyCandidate{
				CoreQuestionID: item.CoreQuestionID,
				Content:        item.Content,
			})
		}
		if aiRes, err := s.classifier.ClassifyAndCheck(ctx, aiCandidates, topics, existingForSemantic, nil, nil); err == nil {
			for i := range items {
				res, ok := aiRes[items[i].CoreQuestionID]
				if !ok {
					continue
				}
				// Upgrade NEW items when Layer 4 finds conceptual overlap.
				// Level-aware rule: same concept for a DIFFERENT seniority level is flagged as SIMILAR (allowed to save as new).
				if items[i].Status == domain.MatchNew && res.SemanticMatchID != nil && res.SemanticScore >= 0.78 {
					if matched, exists := existingMap[*res.SemanticMatchID]; exists {
						mCopy := matched
						items[i].Existing = &mCopy
						items[i].SimilarityScore = res.SemanticScore
						items[i].MatchLayer = "semantic"
						differentLevel := items[i].LevelID != nil && matched.LevelID != nil && *items[i].LevelID != *matched.LevelID
						if differentLevel {
							items[i].Status = domain.MatchSimilar
							if res.SemanticReason != "" {
								items[i].MatchReason = "Different seniority level — " + res.SemanticReason
							} else {
								items[i].MatchReason = "Same concept as an existing question targeting a different seniority level."
							}
						} else {
							items[i].MatchReason = res.SemanticReason
							if res.SemanticScore >= 0.90 {
								items[i].Status = domain.MatchSemanticDuplicate
							} else {
								items[i].Status = domain.MatchSimilar
							}
						}
					}
				}
			}
		}
	}

	summary, err := s.repo.Summary(ctx, ownerID)
	if err != nil {
		return domain.BulkSavePreviewResult{}, err
	}
	return domain.BulkSavePreviewResult{
		Items:   items,
		Summary: summary,
		Topics:  topics,
	}, nil
}

// BulkClassify performs on-demand AI + Bloom's Taxonomy classification (Topic, Question Type, Difficulty, Tags)
// for 1..50 questions belonging to an owned Job Posting, with deterministic Bloom's verb fallback per BR-10.
func (s *Service) BulkClassify(ctx context.Context, ownerID uuid.UUID, role string, in domain.BulkClassifyInput) (domain.BulkClassifyResult, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.BulkClassifyResult{}, err
	}
	if in.PostingID == uuid.Nil {
		return domain.BulkClassifyResult{}, invalid("posting_id is required")
	}
	if len(in.CoreQuestionIDs) == 0 || len(in.CoreQuestionIDs) > domain.MaxBulkSaveItems {
		return domain.BulkClassifyResult{}, invalid("core_question_ids must contain 1 to 50 items")
	}
	seenIDs := make(map[uuid.UUID]struct{}, len(in.CoreQuestionIDs))
	for _, id := range in.CoreQuestionIDs {
		if id == uuid.Nil {
			return domain.BulkClassifyResult{}, invalid("invalid core_question_id")
		}
		if _, dup := seenIDs[id]; dup {
			return domain.BulkClassifyResult{}, invalid("duplicate core_question_id in request")
		}
		seenIDs[id] = struct{}{}
	}

	sources, err := s.repo.ReadPostingSourceQuestions(ctx, ownerID, in.PostingID, in.CoreQuestionIDs)
	if err != nil {
		return domain.BulkClassifyResult{}, err
	}
	items := make([]domain.BulkSavePreviewItem, 0, len(in.CoreQuestionIDs))
	for _, id := range in.CoreQuestionIDs {
		src, ok := sources[id]
		if !ok {
			return domain.BulkClassifyResult{}, apperror.New(apperror.CodeCoreQuestionNotFound, "one or more selected questions do not belong to this job posting")
		}
		items = append(items, domain.BulkSavePreviewItem{
			CoreQuestionID: src.CoreQuestionID,
			Content:        src.Content,
			Tags:           []string{},
		})
	}

	framework, err := s.repo.ResolveFrameworkForOwner(ctx, ownerID, in.FrameworkID)
	if err != nil {
		return domain.BulkClassifyResult{}, err
	}
	var retrievedChunks []domain.FrameworkChunk
	if framework != nil {
		var queryBuilder strings.Builder
		for _, it := range items {
			queryBuilder.WriteString(it.Content)
			queryBuilder.WriteByte(' ')
		}
		retrievedChunks, _ = s.repo.RetrieveFrameworkChunks(ctx, framework.ID, queryBuilder.String(), 8)
	}

	topics, _ := s.repo.ListTopics(ctx, ownerID)
	topicMap := make(map[uuid.UUID]domain.Topic, len(topics))
	for _, t := range topics {
		topicMap[t.ID] = t
	}
	reasons := make(map[uuid.UUID]string, len(items))
	if s.classifier != nil && len(items) > 0 && len(topics) > 0 {
		aiCandidates := make([]ai.BankClassifyCandidate, 0, len(items))
		for _, item := range items {
			aiCandidates = append(aiCandidates, ai.BankClassifyCandidate{
				CoreQuestionID: item.CoreQuestionID,
				Content:        item.Content,
			})
		}
		if aiRes, err := s.classifier.ClassifyAndCheck(ctx, aiCandidates, topics, nil, framework, retrievedChunks); err == nil {
			for i := range items {
				res, ok := aiRes[items[i].CoreQuestionID]
				if !ok {
					continue
				}
				if res.TopicID != nil {
					if t, exists := topicMap[*res.TopicID]; exists {
						tid, tname, tpath := t.ID, t.Name, t.Path
						items[i].TopicID = &tid
						items[i].TopicName = &tname
						items[i].TopicPath = &tpath
					}
				}
				if res.QuestionType != nil {
					items[i].QuestionType = res.QuestionType
				}
				if res.Difficulty != nil {
					items[i].Difficulty = res.Difficulty
				}
				if res.DifficultyReason != "" {
					reasons[items[i].CoreQuestionID] = res.DifficultyReason
				}
				if len(res.Tags) > 0 {
					items[i].Tags = questiontext.MergeTags(items[i].Tags, res.Tags)
				}
			}
		}
	}

	// Deterministic RAG-chunk fallback for any field AI did not populate (zero hardcoded Bloom rules).
	fwName := ""
	if framework != nil {
		fwName = framework.Name
	}
	applyFallbackClassification(items, topics, fwName, retrievedChunks, reasons)

	out := make([]domain.BulkClassifyItem, 0, len(items))
	for _, it := range items {
		out = append(out, domain.BulkClassifyItem{
			CoreQuestionID:   it.CoreQuestionID,
			TopicID:          it.TopicID,
			TopicName:        it.TopicName,
			TopicPath:        it.TopicPath,
			QuestionType:     it.QuestionType,
			Difficulty:       it.Difficulty,
			DifficultyReason: reasons[it.CoreQuestionID],
			Tags:             it.Tags,
		})
	}
	var fwID *uuid.UUID
	if framework != nil {
		id := framework.ID
		fwID = &id
	}
	return domain.BulkClassifyResult{
		FrameworkID:   fwID,
		FrameworkName: fwName,
		Items:         out,
	}, nil
}

func applyFallbackClassification(items []domain.BulkSavePreviewItem, topics []domain.Topic, frameworkName string, chunks []domain.FrameworkChunk, reasons map[uuid.UUID]string) {
	topicByPath := make(map[string]domain.Topic, len(topics))
	for _, t := range topics {
		topicByPath[t.Path] = t
	}
	type rule struct {
		keywords []string
		path     string
		tags     []string
	}
	rules := []rule{
		{[]string{"rollback", "roll back", "incident", "reliability", "observability", "slo", "sla", "monitoring", "alerting", "outage", "phased rollout"}, "/cloud-devops/observability", []string{"reliability", "devops", "incident-response"}},
		{[]string{"docker", "kubernetes", "k8s", "container", "terraform", "infrastructure", "helm"}, "/cloud-devops/containers-infra", []string{"infrastructure", "devops"}},
		{[]string{"ci/cd", "pipeline", "deploy", "deployment", "github actions", "release"}, "/cloud-devops/cicd-deployment", []string{"ci-cd", "deployment"}},
		{[]string{"sql", "postgres", "postgresql", "mysql", "database", "index", "indexing", "query", "transaction", "acid", "isolation", "nosql", "mongodb", "schema"}, "/software-engineering/databases", []string{"databases", "sql"}},
		{[]string{"security", "auth", "oauth", "jwt", "csrf", "xss", "rbac", "token", "encryption", "spring security", "securityfilterchain"}, "/software-engineering/security-auth", []string{"security", "auth", "backend"}},
		{[]string{"rate limit", "caching", "cache", "redis", "queue", "kafka", "distributed", "scalability", "microservices", "load balanc", "system design", "idempoten"}, "/software-engineering/system-design", []string{"system-design", "backend"}},
		{[]string{"react", "next.js", "nextjs", "frontend", "css", "aria", "accessibility", "accessible", "wcag", "dom", "browser", "tailwind", "vue", "angular", "client-side", "data fetching", "ui", "component"}, "/software-engineering/frontend", []string{"frontend", "ui"}},
		{[]string{"typescript", "javascript", "promise", "event loop"}, "/software-engineering/frontend", []string{"typescript", "frontend"}},
		{[]string{"design review", "code review", "architecture", "system design"}, "/software-engineering/system-design", []string{"system-design", "architecture"}},
		{[]string{"golang", "goroutine", "channel", "gin", "java", "spring boot", "jvm", "hibernate", "jpa", "node.js", "express", "nestjs", "rest", "api", "endpoint", "grpc", "backend", "concurrency"}, "/software-engineering/backend", []string{"backend", "api"}},
		{[]string{"llm", "prompt", "rag", "embedding", "model", "ai", "hallucination"}, "/data-ai/llm-ai-systems", []string{"ai", "llm"}},
		{[]string{"test", "testing", "qa", "playwright", "cypress", "selenium", "mock", "unit test", "e2e"}, "/qa/testing-automation", []string{"testing", "qa"}},
		{[]string{"describe a situation", "tell me about a time", "conflict", "stakeholder", "team", "trade-off", "communicate"}, "/soft-skills/communication-leadership", []string{"behavioral", "communication"}},
	}
	for i := range items {
		lower := strings.ToLower(items[i].Content)
		for _, r := range rules {
			matched := false
			for _, kw := range r.keywords {
				if strings.Contains(lower, kw) {
					matched = true
					break
				}
			}
			if !matched {
				continue
			}
			if items[i].TopicID == nil {
				if tp, ok := topicByPath[r.path]; ok {
					tid, tname, tpath := tp.ID, tp.Name, tp.Path
					items[i].TopicID = &tid
					items[i].TopicName = &tname
					items[i].TopicPath = &tpath
				}
			}
			if len(items[i].Tags) == 0 {
				items[i].Tags = questiontext.MergeTags(items[i].Tags, r.tags)
			}
			break
		}
		if items[i].QuestionType == nil {
			qt := inferQuestionType(lower)
			items[i].QuestionType = &qt
		}
		if items[i].Difficulty == nil {
			diff, reason := inferDifficultyFromChunks(lower, frameworkName, chunks)
			items[i].Difficulty = &diff
			if reasons != nil && reasons[items[i].CoreQuestionID] == "" && reason != "" {
				reasons[items[i].CoreQuestionID] = reason
			}
		}
	}
}

func inferQuestionType(lower string) string {
	for _, kw := range []string{"debug", "troubleshoot", "incident", "outage", "rollback", "roll back", "intermittent", "latency", "slow query", "memory leak", "deadlock", "production issue", "root cause", "bottleneck", "diagnos", "crash", "failing"} {
		if strings.Contains(lower, kw) {
			return domain.QuestionTypeDebugging
		}
	}
	for _, kw := range []string{"design a ", "architect", "scalab", "high availability", "distributed", "microservice", "system design", "trade-off", "tradeoff", "load balanc", "sharding", "replication", "event-driven", "throughput"} {
		if strings.Contains(lower, kw) {
			return domain.QuestionTypeSystemDesign
		}
	}
	for _, kw := range []string{"tell me about a time", "describe a situation", "disagree", "conflict", "teammate", "stakeholder", "mentor", "leadership", "feedback", "deadline", "collaborat"} {
		if strings.Contains(lower, kw) {
			return domain.QuestionTypeBehavioral
		}
	}
	for _, kw := range []string{"algorithm", "complexity", "big-o", "data structure", "optimize", "rate limit", "edge case", "logic", "reconsider your initial approach", "prove"} {
		if strings.Contains(lower, kw) {
			return domain.QuestionTypeProblemSolving
		}
	}
	for _, kw := range []string{"how would you implement", "how do you configure", "walk through", "in practice", "hands-on", "write a ", "build a ", "deploy", "migrate", "ci/cd", "pipeline", "testing strategy", "unit test", "integration test", "middleware", "endpoint"} {
		if strings.Contains(lower, kw) {
			return domain.QuestionTypePractical
		}
	}
	return domain.QuestionTypeConceptual
}

// BulkSaveConfirm validates batch decisions (including rejecting duplicate target_id in replace_old)
// and commits them atomically.
func (s *Service) BulkSaveConfirm(ctx context.Context, ownerID uuid.UUID, role string, in domain.BulkSaveConfirmInput) (domain.BulkSaveConfirmResult, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.BulkSaveConfirmResult{}, err
	}
	if in.PostingID == uuid.Nil {
		return domain.BulkSaveConfirmResult{}, invalid("posting_id is required")
	}
	if len(in.Items) == 0 || len(in.Items) > domain.MaxBulkSaveItems {
		return domain.BulkSaveConfirmResult{}, invalid("items must contain 1 to 50 entries")
	}

	seenCore := make(map[uuid.UUID]struct{}, len(in.Items))
	seenTargets := make(map[uuid.UUID]struct{})
	normalized := make([]domain.BulkSaveConfirmItem, 0, len(in.Items))

	for _, item := range in.Items {
		if item.CoreQuestionID == uuid.Nil {
			return domain.BulkSaveConfirmResult{}, invalid("invalid core_question_id")
		}
		if _, dup := seenCore[item.CoreQuestionID]; dup {
			return domain.BulkSaveConfirmResult{}, invalid("duplicate core_question_id in request")
		}
		seenCore[item.CoreQuestionID] = struct{}{}

		switch item.Action {
		case domain.ActionSaveNew, domain.ActionSkip:
			// valid
		case domain.ActionReplaceOld, domain.ActionMergeTags:
			if item.TargetID == nil || *item.TargetID == uuid.Nil {
				return domain.BulkSaveConfirmResult{}, invalid("target_id is required for replace_old or merge_tags")
			}
			if item.ExpectedUpdatedAt == nil || item.ExpectedUpdatedAt.IsZero() {
				return domain.BulkSaveConfirmResult{}, invalid("expected_updated_at is required for replace_old or merge_tags")
			}
			if _, dup := seenTargets[*item.TargetID]; dup {
				return domain.BulkSaveConfirmResult{}, invalid("duplicate target_id in batch")
			}
			seenTargets[*item.TargetID] = struct{}{}
		default:
			return domain.BulkSaveConfirmResult{}, invalid("invalid action; must be save_new, skip, replace_old, or merge_tags")
		}

		if item.HasTags {
			tags, err := validateTags(item.Tags)
			if err != nil {
				return domain.BulkSaveConfirmResult{}, err
			}
			item.Tags = tags
		}
		if item.HasDifficulty {
			diff, err := validateDifficulty(item.Difficulty)
			if err != nil {
				return domain.BulkSaveConfirmResult{}, err
			}
			item.Difficulty = diff
		}
		if item.HasQuestionType {
			qt, err := validateQuestionType(item.QuestionType)
			if err != nil {
				return domain.BulkSaveConfirmResult{}, err
			}
			item.QuestionType = qt
		}
		normalized = append(normalized, item)
	}

	// Screen authoritative posting content/expected answers for safety before write.
	coreIDs := make([]uuid.UUID, 0, len(normalized))
	for _, item := range normalized {
		coreIDs = append(coreIDs, item.CoreQuestionID)
	}
	sources, err := s.repo.ReadPostingSourceQuestions(ctx, ownerID, in.PostingID, coreIDs)
	if err != nil {
		return domain.BulkSaveConfirmResult{}, err
	}
	for _, item := range normalized {
		src, ok := sources[item.CoreQuestionID]
		if !ok {
			return domain.BulkSaveConfirmResult{}, apperror.New(apperror.CodeCoreQuestionNotFound, "one or more selected questions do not belong to this job posting")
		}
		if item.Action == domain.ActionSkip {
			continue
		}
		if _, err := validateContent(src.Content); err != nil {
			return domain.BulkSaveConfirmResult{}, err
		}
		if src.ExpectedAnswer != nil && textsafe.LooksLikeInjection(*src.ExpectedAnswer) {
			return domain.BulkSaveConfirmResult{}, invalid("expected answer contains unsafe instructions")
		}
	}

	result, err := s.repo.BulkSaveConfirm(ctx, ownerID, domain.BulkSaveConfirmInput{
		PostingID: in.PostingID,
		Items:     normalized,
	})
	if err != nil {
		return domain.BulkSaveConfirmResult{}, err
	}
	logger.FromContext(ctx).Info("reusable questions bulk saved",
		logger.Op("reusablebank.bulk_save_confirm"),
		logger.String("owner_id", ownerID.String()),
		logger.String("posting_id", in.PostingID.String()),
		logger.Int("saved", result.SavedCount),
		logger.Int("replaced", result.ReplacedCount),
		logger.Int("skipped", result.SkippedCount),
		logger.Int("failed", result.FailedCount),
	)
	return result, nil
}

func validateContent(raw string) (string, error) {
	if !utf8.ValidString(raw) {
		return "", invalid("content must be valid UTF-8")
	}
	if strings.ContainsRune(raw, 0) {
		return "", invalid("content must not contain null characters")
	}
	cleaned := textsafe.SanitizeOutput(raw)
	n := utf8.RuneCountInString(cleaned)
	if n < 1 || n > domain.MaxQuestionRunes {
		return "", invalid("content must contain 1 to 1000 characters")
	}
	if textsafe.LooksLikeInjection(cleaned) {
		return "", invalid("content contains unsafe instructions")
	}
	return cleaned, nil
}

func validateOptionalExpectedAnswer(raw *string) (*string, error) {
	if raw == nil {
		return nil, nil
	}
	if !utf8.ValidString(*raw) {
		return nil, invalid("expected answer must be valid UTF-8")
	}
	if strings.ContainsRune(*raw, 0) {
		return nil, invalid("expected answer must not contain null characters")
	}
	cleaned := textsafe.SanitizeOutput(*raw)
	if cleaned == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(cleaned) > domain.MaxExpectedAnswerRunes || len(strings.Fields(cleaned)) > domain.MaxExpectedAnswerWords {
		return nil, invalid("expected answer must be at most 100 words and 1000 characters")
	}
	if textsafe.LooksLikeInjection(cleaned) {
		return nil, invalid("expected answer contains unsafe instructions")
	}
	return &cleaned, nil
}

func validateTags(raw []string) ([]string, error) {
	tags, err := questiontext.NormalizeTags(raw)
	if err != nil {
		switch {
		case errors.Is(err, questiontext.ErrTooManyTags):
			return nil, invalid("at most 10 tags are allowed")
		case errors.Is(err, questiontext.ErrTagUnsafe):
			return nil, invalid("tag contains unsafe instructions")
		default:
			return nil, invalid("each tag must be 1 to 32 valid characters")
		}
	}
	return tags, nil
}

func validateDifficulty(raw *string) (*string, error) {
	if raw == nil {
		return nil, nil
	}
	val := strings.ToLower(strings.TrimSpace(*raw))
	if val == "" {
		return nil, nil
	}
	switch val {
	case domain.DifficultyEasy, domain.DifficultyMedium, domain.DifficultyHard:
		return &val, nil
	default:
		return nil, invalid("difficulty must be easy, medium, or hard")
	}
}

func validateQuestionType(raw *string) (*string, error) {
	if raw == nil {
		return nil, nil
	}
	val := strings.ToLower(strings.TrimSpace(*raw))
	if val == "" {
		return nil, nil
	}
	switch val {
	case domain.QuestionTypeConceptual, domain.QuestionTypePractical, domain.QuestionTypeDebugging,
		domain.QuestionTypeProblemSolving, domain.QuestionTypeSystemDesign, domain.QuestionTypeBehavioral:
		return &val, nil
	default:
		return nil, invalid("question_type must be conceptual, practical, debugging, problem_solving, system_design, or behavioral")
	}
}

func normalizeListQuery(q domain.ListQuery) (domain.ListQuery, error) {
	if q.Status == "" {
		q.Status = domain.StatusActive
	}
	switch q.Status {
	case domain.StatusActive, domain.StatusArchived, domain.StatusNeedsAttention:
	default:
		return domain.ListQuery{}, invalid("status must be active, archived, or needs_attention")
	}

	if q.Sort == "" {
		q.Sort = domain.SortUpdatedDesc
	}
	switch q.Sort {
	case domain.SortUpdatedDesc, domain.SortCreatedDesc, domain.SortMostUsed:
	default:
		return domain.ListQuery{}, invalid("sort must be updated_desc, created_desc, or most_used")
	}

	if q.Difficulty != "" {
		d := strings.ToLower(strings.TrimSpace(q.Difficulty))
		switch d {
		case domain.DifficultyEasy, domain.DifficultyMedium, domain.DifficultyHard:
			q.Difficulty = d
		default:
			return domain.ListQuery{}, invalid("difficulty must be easy, medium, or hard")
		}
	}

	if q.QuestionType != "" {
		qt := strings.ToLower(strings.TrimSpace(q.QuestionType))
		switch qt {
		case domain.QuestionTypeConceptual, domain.QuestionTypePractical, domain.QuestionTypeDebugging,
			domain.QuestionTypeProblemSolving, domain.QuestionTypeSystemDesign, domain.QuestionTypeBehavioral:
			q.QuestionType = qt
		default:
			return domain.ListQuery{}, invalid("question_type must be conceptual, practical, debugging, problem_solving, system_design, or behavioral")
		}
	}

	if len(q.Tags) > 0 {
		tags, err := validateTags(q.Tags)
		if err != nil {
			return domain.ListQuery{}, err
		}
		q.Tags = tags
	}

	q.Search = strings.TrimSpace(textsafe.Clean(q.Search))
	if utf8.RuneCountInString(q.Search) > 200 {
		return domain.ListQuery{}, invalid("search query is too long")
	}

	if q.Limit == 0 {
		q.Limit = domain.DefaultPageLimit
	}
	if q.Limit < 1 || q.Limit > domain.MaxPageLimit || q.Offset < 0 {
		return domain.ListQuery{}, invalid("invalid pagination parameters")
	}
	return q, nil
}
