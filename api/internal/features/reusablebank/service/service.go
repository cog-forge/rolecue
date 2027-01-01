// Package service implements the business rules, validation, sanitization, and duplicate classification
// for the private reusable Question Bank (WS-1A).
package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/internal/pkg/scope"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Repository is the persistence boundary required by Service.
// idempotencyStore is implemented by the Postgres repository; test fakes may omit it.
type idempotencyStore interface {
	LoadIdempotentConfirm(ctx context.Context, ownerID uuid.UUID, key string) (domain.BulkSaveConfirmResult, bool, error)
	StoreIdempotentConfirm(ctx context.Context, ownerID uuid.UUID, key string, result domain.BulkSaveConfirmResult) error
}

// previewStore keeps the 15-minute preview snapshots (FR-S07); fakes may omit it.
// capacitySummarizer is the cheap summary a save preview uses; a repository without it gets the full Summary.
type capacitySummarizer interface {
	CapacitySummary(ctx context.Context, ownerID uuid.UUID) (domain.Summary, error)
}

type previewStore interface {
	SavePreviewSnapshot(ctx context.Context, ownerID, postingID uuid.UUID, hashes map[string]string, result domain.BulkSavePreviewResult) (uuid.UUID, error)
	LoadPreviewHashes(ctx context.Context, ownerID, postingID, previewID uuid.UUID) (map[string]string, bool, error)
	LoadPreviewTargets(ctx context.Context, ownerID, postingID, previewID uuid.UUID) (map[uuid.UUID]uuid.UUID, error)
}

// sourceHash fingerprints the parts of a posting question a save copies.
func sourceHash(content string, answer *string) string {
	h := sha256.New()
	h.Write([]byte(content))
	h.Write([]byte{0})
	if answer != nil {
		h.Write([]byte(*answer))
	}
	return hex.EncodeToString(h.Sum(nil))
}

// personalStore is implemented by the Postgres repository; fakes may omit it (suggestions then use AI and rules only).
type personalStore interface {
	FindSimilarClassified(ctx context.Context, ownerID uuid.UUID, tokenSets [][]string, limit int) ([][]domain.Neighbour, error)
}

type topicEditor interface {
	RenameCustomTopic(ctx context.Context, ownerID, id uuid.UUID, name string) (domain.Topic, error)
	DeleteCustomTopic(ctx context.Context, ownerID, id uuid.UUID) error
}

type Repository interface {
	List(ctx context.Context, ownerID uuid.UUID, query domain.ListQuery) (domain.ListResult, error)
	ListTags(ctx context.Context, ownerID uuid.UUID) ([]string, error)
	ListTopics(ctx context.Context, ownerID uuid.UUID) ([]domain.Topic, error)
	CreateCustomSubtopic(ctx context.Context, ownerID uuid.UUID, parentID *uuid.UUID, name, slug string) (domain.Topic, error)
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
	FindExactActiveBatch(ctx context.Context, ownerID uuid.UUID, hashes []string) (map[string]domain.ExistingSummary, error)
	FindLexicalCandidates(ctx context.Context, ownerID uuid.UUID, tokenSets [][]string) ([][]domain.NearDupCandidate, error)
	Create(ctx context.Context, ownerID uuid.UUID, in domain.CreateInput) (domain.Question, error)
	Update(ctx context.Context, ownerID, id uuid.UUID, patch domain.UpdatePatch) (domain.Question, error)
	Delete(ctx context.Context, ownerID, id uuid.UUID) error
	ReadPostingSourceQuestions(ctx context.Context, ownerID, postingID uuid.UUID, coreIDs []uuid.UUID) (map[uuid.UUID]domain.PostingSourceQuestion, error)
	BulkSaveConfirm(ctx context.Context, ownerID uuid.UUID, in domain.BulkSaveConfirmInput) (domain.BulkSaveConfirmResult, error)
}

// DuplicateChecker is the lighter "same meaning" check a classifier may offer: it returns matches only, so a bulk
// save preview does not pay for a full classification it throws away.
type DuplicateChecker interface {
	CheckDuplicates(ctx context.Context, candidates []ai.BankClassifyCandidate, existing []domain.ExistingSummary) (map[uuid.UUID]ai.BankClassifyResult, error)
}

type BankClassifier interface {
	ClassifyAndCheck(ctx context.Context, candidates []ai.BankClassifyCandidate, topics []domain.Topic, existing []domain.ExistingSummary, framework *domain.ClassificationFramework, retrievedChunks []domain.FrameworkChunk) (map[uuid.UUID]ai.BankClassifyResult, error)
}

// OptionPolicy tells which values of a configurable list (difficulty, question type) an account may store.
// The Question Bank 2.0 service implements it; without one the built-in values apply.
type OptionPolicy interface {
	Allowed(ctx context.Context, ownerID uuid.UUID, kind string) (func(key string) bool, error)
}

// Option list kinds the policy is asked about.
const (
	KindDifficulty   = "difficulty"
	KindQuestionType = "question_type"
)

type Service struct {
	scope      scope.Checker
	repo       Repository
	classifier BankClassifier
	options    OptionPolicy
	cache      cache.Store
}

// SetScopeChecker turns on the software-engineering scope check of what is saved.
func (s *Service) SetScopeChecker(c scope.Checker) { s.scope = c }

func NewService(repo Repository) *Service {
	return &Service{repo: repo}
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

func (s *Service) SetClassifier(c BankClassifier) { s.classifier = c }

// SetOptionPolicy lets accounts define their own difficulty and question-type values.
func (s *Service) SetOptionPolicy(p OptionPolicy) { s.options = p }

// classifyChoices is implemented by the Question Bank 2.0 service: the account's own difficulty levels and
// question types, so a value the recruiter added is one the AI can assign.
type classifyChoices interface {
	ClassifyChoices(ctx context.Context, ownerID uuid.UUID) (ai.ClassifyOptions, error)
}

func (s *Service) withClassifyChoices(ctx context.Context, ownerID uuid.UUID) context.Context {
	if src, ok := s.options.(classifyChoices); ok {
		if o, err := src.ClassifyChoices(ctx, ownerID); err == nil {
			return ai.WithClassifyOptions(ctx, o)
		}
	}
	return ctx
}

func builtinAllowed(kind string) func(string) bool {
	return func(k string) bool {
		if kind == KindDifficulty {
			switch k {
			case domain.DifficultyEasy, domain.DifficultyMedium, domain.DifficultyHard:
				return true
			}
			return false
		}
		switch k {
		case domain.QuestionTypeConceptual, domain.QuestionTypePractical, domain.QuestionTypeDebugging,
			domain.QuestionTypeProblemSolving, domain.QuestionTypeSystemDesign, domain.QuestionTypeBehavioral:
			return true
		}
		return false
	}
}

func (s *Service) allowed(ctx context.Context, ownerID uuid.UUID, kind string) (func(string) bool, error) {
	if s.options == nil {
		return builtinAllowed(kind), nil
	}
	return s.options.Allowed(ctx, ownerID, kind)
}

func (s *Service) validateDifficulty(ctx context.Context, ownerID uuid.UUID, raw *string) (*string, error) {
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return nil, nil // clearing a value needs no list
	}
	allowed, err := s.allowed(ctx, ownerID, KindDifficulty)
	if err != nil {
		return nil, err
	}
	return validateOptionKey(raw, allowed, "difficulty")
}

func (s *Service) validateQuestionType(ctx context.Context, ownerID uuid.UUID, raw *string) (*string, error) {
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return nil, nil // clearing a value needs no list
	}
	allowed, err := s.allowed(ctx, ownerID, KindQuestionType)
	if err != nil {
		return nil, err
	}
	return validateOptionKey(raw, allowed, "question_type")
}

// detectors is the ordered blocking duplicate-detection chain: exact first, then lexical.
func (s *Service) detectors() []Detector {
	return []Detector{ExactDetector{repo: s.repo}, LexicalDetector{repo: s.repo}}
}

// semanticMatches runs the same-meaning check with the light duplicate prompt when the classifier has one, and with
// the full classification call otherwise.
func (s *Service) semanticMatches(ctx context.Context, ownerID uuid.UUID, cands []ai.BankClassifyCandidate, topics []domain.Topic, existing []domain.ExistingSummary) (map[uuid.UUID]ai.BankClassifyResult, error) {
	if dc, ok := s.classifier.(DuplicateChecker); ok {
		return dc.CheckDuplicates(ctx, cands, existing)
	}
	return s.classifier.ClassifyAndCheck(s.withClassifyChoices(ctx, ownerID), cands, topics, existing, nil, nil)
}

func invalid(msg string) error {
	return apperror.New(apperror.CodeValidation, msg)
}

// topicNameIssue says why a topic name outside 1 to 80 characters was refused.
func topicNameIssue(name string) apperror.FieldIssue {
	if name == "" {
		return apperror.Field("name", apperror.ReasonRequired)
	}
	return apperror.TooLong("name", 80)
}

// refuse is a VALIDATION_ERROR that names the request field, so the form shows it under that field.
func refuse(msg, field, reason string) error {
	return apperror.Invalid(msg, apperror.Field(field, reason))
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
	q, err := s.normalizeListQuery(ctx, ownerID, query)
	if err != nil {
		return domain.ListResult{}, err
	}
	if s.cache == nil {
		return s.repo.List(ctx, ownerID, q)
	}
	key := fmt.Sprintf("rb:list:%s:o%d:g%d:rg%d:ro%d:%s",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
		s.cache.Epoch(cache.NSRubricsGlobal()),
		s.cache.Epoch(cache.NSRubricsOwner(ownerID)),
		cache.HashKey(q),
	)
	return cache.GetOrLoad(ctx, s.cache, key, 60*time.Second, func(loadCtx context.Context) (domain.ListResult, error) {
		return s.repo.List(loadCtx, ownerID, q)
	})
}

// ListTags returns distinct normalized tags across the owner's active Question Bank.
func (s *Service) ListTags(ctx context.Context, ownerID uuid.UUID, role string) ([]string, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	if s.cache == nil {
		return s.repo.ListTags(ctx, ownerID)
	}
	key := fmt.Sprintf("rb:tags:%s:o%d:g%d",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
	)
	tags, err := cache.GetOrLoad(ctx, s.cache, key, 120*time.Second, func(loadCtx context.Context) ([]string, error) {
		return s.repo.ListTags(loadCtx, ownerID)
	})
	if err != nil || tags == nil {
		return tags, err
	}
	out := make([]string, len(tags))
	copy(out, tags)
	return out, nil
}

// ListTopics returns the 4-tier System + Recruiter custom taxonomy with recursive active question counts.
func (s *Service) ListTopics(ctx context.Context, ownerID uuid.UUID, role string) ([]domain.Topic, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	if s.cache == nil {
		return s.repo.ListTopics(ctx, ownerID)
	}
	key := fmt.Sprintf("rb:topics:%s:o%d:g%d",
		ownerID.String(),
		s.cache.Epoch(cache.NSQBankOwner(ownerID)),
		s.cache.Epoch(cache.NSQBankGlobal()),
	)
	topics, err := cache.GetOrLoad(ctx, s.cache, key, 180*time.Second, func(loadCtx context.Context) ([]domain.Topic, error) {
		return s.repo.ListTopics(loadCtx, ownerID)
	})
	if err != nil || topics == nil {
		return topics, err
	}
	out := make([]domain.Topic, len(topics))
	copy(out, topics)
	return out, nil
}

// CreateCustomSubtopic creates a Recruiter-scoped topic: top-level when parentID is nil,
// or nested under an existing topic up to 8 levels deep.
func (s *Service) CreateCustomSubtopic(ctx context.Context, ownerID uuid.UUID, role string, parentID *uuid.UUID, name string) (domain.Topic, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Topic{}, err
	}
	if parentID != nil && *parentID == uuid.Nil {
		parentID = nil
	}
	cleanName := strings.TrimSpace(textsafe.SanitizeOutput(name))
	if cleanName == "" || utf8.RuneCountInString(cleanName) > 80 {
		return domain.Topic{}, apperror.New(apperror.CodeQuestionTopicNameLength, "topic name must be 1 to 80 characters").WithFields(topicNameIssue(cleanName))
	}
	slug := slugifyTopic(cleanName)
	if slug == "" {
		return domain.Topic{}, refuse("topic name must contain letters or digits", "name", apperror.ReasonInvalid)
	}
	topic, err := s.repo.CreateCustomSubtopic(ctx, ownerID, parentID, cleanName, slug)
	if err != nil {
		return domain.Topic{}, err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankOwner(ownerID))
	}
	return topic, nil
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
	if s.cache == nil {
		return s.repo.ListSystemTopics(ctx)
	}
	key := fmt.Sprintf("rb:admin:topics:g%d", s.cache.Epoch(cache.NSQBankGlobal()))
	topics, err := cache.GetOrLoad(ctx, s.cache, key, 5*time.Minute, func(loadCtx context.Context) ([]domain.Topic, error) {
		return s.repo.ListSystemTopics(loadCtx)
	})
	if err != nil || topics == nil {
		return topics, err
	}
	out := make([]domain.Topic, len(topics))
	copy(out, topics)
	return out, nil
}

func (s *Service) AdminCreateTopic(ctx context.Context, role string, parentID *uuid.UUID, name string) (domain.Topic, error) {
	if err := requireAdmin(role); err != nil {
		return domain.Topic{}, err
	}
	cleanName := strings.TrimSpace(textsafe.SanitizeOutput(name))
	if cleanName == "" || utf8.RuneCountInString(cleanName) > 80 {
		return domain.Topic{}, apperror.New(apperror.CodeQuestionTopicNameLength, "topic name must be 1 to 80 characters").WithFields(topicNameIssue(cleanName))
	}
	slug := slugifyTopic(cleanName)
	if slug == "" {
		return domain.Topic{}, refuse("topic name must contain letters or digits", "name", apperror.ReasonInvalid)
	}
	topic, err := s.repo.CreateSystemTopic(ctx, parentID, cleanName, slug)
	if err != nil {
		return domain.Topic{}, err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return topic, nil
}

func (s *Service) AdminUpdateTopic(ctx context.Context, role string, id uuid.UUID, name string) (domain.Topic, error) {
	if err := requireAdmin(role); err != nil {
		return domain.Topic{}, err
	}
	cleanName := strings.TrimSpace(textsafe.SanitizeOutput(name))
	if cleanName == "" || utf8.RuneCountInString(cleanName) > 80 {
		return domain.Topic{}, apperror.New(apperror.CodeQuestionTopicNameLength, "topic name must be 1 to 80 characters").WithFields(topicNameIssue(cleanName))
	}
	slug := slugifyTopic(cleanName)
	if slug == "" {
		return domain.Topic{}, refuse("topic name must contain letters or digits", "name", apperror.ReasonInvalid)
	}
	topic, err := s.repo.UpdateSystemTopic(ctx, id, cleanName, slug)
	if err != nil {
		return domain.Topic{}, err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return topic, nil
}

func (s *Service) AdminDeleteTopic(ctx context.Context, role string, id uuid.UUID) error {
	if err := requireAdmin(role); err != nil {
		return err
	}
	if err := s.repo.DeleteSystemTopic(ctx, id); err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal())
	}
	return nil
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
	difficulty, err := s.validateDifficulty(ctx, ownerID, in.Difficulty)
	if err != nil {
		return domain.Question{}, err
	}
	questionType, err := s.validateQuestionType(ctx, ownerID, in.QuestionType)
	if err != nil {
		return domain.Question{}, err
	}
	answer, err := validateOptionalExpectedAnswer(in.ExpectedAnswer)
	if err != nil {
		return domain.Question{}, err
	}
	if err := scope.Refuse(ctx, s.scope, []string{content}, scope.Field("content")); err != nil {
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
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankOwner(ownerID), cache.NSRubricsOwner(ownerID))
	}
	logger.FromContext(ctx).Info("reusable question created",
		logger.Op("reusablebank.create"),
		logger.String("owner_id", ownerID.String()),
		logger.String("question_id", created.ID.String()),
	)
	return created, nil
}

// Update validates and applies an edit.
func (s *Service) Update(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, patch domain.UpdatePatch) (domain.Question, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Question{}, err
	}
	if patch.ExpectedUpdatedAt.IsZero() {
		return domain.Question{}, invalid("expected_updated_at is required")
	}
	if !patch.HasContentOrMetadataChanges() {
		return domain.Question{}, invalid("at least one field must be provided")
	}
	if patch.Content != nil {
		content, err := validateContent(*patch.Content)
		if err != nil {
			return domain.Question{}, err
		}
		if err := scope.Refuse(ctx, s.scope, []string{content}, scope.Field("content")); err != nil {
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
		diff, err := s.validateDifficulty(ctx, ownerID, patch.Difficulty)
		if err != nil {
			return domain.Question{}, err
		}
		patch.Difficulty = diff
	}
	if patch.SetQuestionType {
		qt, err := s.validateQuestionType(ctx, ownerID, patch.QuestionType)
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
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankOwner(ownerID), cache.NSRubricsOwner(ownerID))
	}
	state := "active"
	logger.FromContext(ctx).Info("reusable question updated",
		logger.Op("reusablebank.update"),
		logger.String("owner_id", ownerID.String()),
		logger.String("question_id", updated.ID.String()),
		logger.String("state", state),
	)
	return updated, nil
}

// Delete permanently removes a reusable question.
func (s *Service) Delete(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	if err := s.repo.Delete(ctx, ownerID, id); err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankOwner(ownerID), cache.NSRubricsOwner(ownerID))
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
		return domain.BulkSavePreviewResult{}, invalid("core_question_ids must contain 1 to 100 items")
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
	defaultDifficulty, err := s.validateDifficulty(ctx, ownerID, in.Difficulty)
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

	candidates := make([]Candidate, 0, len(in.CoreQuestionIDs))
	for _, id := range in.CoreQuestionIDs {
		candidates = append(candidates, newCandidate(id, sources[id].Content))
	}
	outcome := RunDetectors(ctx, ownerID, candidates, s.detectors())

	items := make([]domain.BulkSavePreviewItem, 0, len(in.CoreQuestionIDs))
	for _, id := range in.CoreQuestionIDs {
		src := sources[id]
		// A difficulty chosen for the whole save wins; otherwise each question keeps the step the posting shows
		// (KAN-412), Medium included: the Recruiter saw it there and changes it in the dialog if it is wrong.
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
		if m, ok := outcome.ByRef[id]; ok {
			preview.Status = m.Status
			preview.MatchLayer = m.Layer
			preview.SimilarityScore = m.Score
			preview.Existing = m.Existing
			preview.DuplicateOfCoreQuestionID = m.BatchRef
		} else if _, skipped := outcome.Skipped[id]; skipped {
			preview.DuplicateCheckSkipped = true
		}
		items = append(items, preview)
	}

	// Layer 4: Scoped Semantic Duplicate Check only (Topic, Question Type, and Difficulty remain manual so Recruiters classify intentionally).
	// The AI reads the closest lexical neighbours of each item (bounded), not the newest rows, so it stays correct at any bank size.
	// Degrades gracefully on AI errors/timeouts per BR-10.
	topics, _ := s.repo.ListTopics(ctx, ownerID)
	semanticStatus := "skipped"
	if s.classifier != nil && len(items) > 0 && !in.SkipSemantic {
		semanticStatus = "done"
		existingForSemantic := semanticReference(outcome.Neighbours, in.CoreQuestionIDs)
		if len(existingForSemantic) < semanticMinExisting {
			if recent, err := s.repo.ListActiveForSemanticCheck(ctx, ownerID, semanticMinExisting); err == nil {
				seen := make(map[uuid.UUID]struct{}, len(existingForSemantic))
				for _, e := range existingForSemantic {
					seen[e.ID] = struct{}{}
				}
				for _, e := range recent {
					if _, dup := seen[e.ID]; !dup {
						existingForSemantic = append(existingForSemantic, e)
					}
				}
			}
		}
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
		aiRes, err := s.semanticMatches(ctx, ownerID, aiCandidates, topics, existingForSemantic)
		if err == nil {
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

	var summary domain.Summary
	if cs, ok := s.repo.(capacitySummarizer); ok {
		summary, err = cs.CapacitySummary(ctx, ownerID)
	} else {
		summary, err = s.repo.Summary(ctx, ownerID)
	}
	if err != nil {
		return domain.BulkSavePreviewResult{}, err
	}
	result := domain.BulkSavePreviewResult{
		SemanticStatus: semanticStatus,
		Items:          items,
		Summary:        summary,
		Topics:         topics,
	}
	if ps, ok := s.repo.(previewStore); ok {
		hashes := make(map[string]string, len(in.CoreQuestionIDs))
		for _, id := range in.CoreQuestionIDs {
			hashes[id.String()] = sourceHash(sources[id].Content, sources[id].ExpectedAnswer)
		}
		// Best effort: without a snapshot, confirm simply skips the changed-source check.
		if id, err := ps.SavePreviewSnapshot(ctx, ownerID, in.PostingID, hashes, result); err == nil {
			result.PreviewID = &id
		}
	}
	return result, nil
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
		return domain.BulkClassifyResult{}, invalid("core_question_ids must contain 1 to 100 items")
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

	// The recruiter's own bank is the first source: their most similar, already classified questions vote on the
	// topic, type, difficulty and tags, and are also handed to the AI as examples of how they classify.
	suggestions := make([]PersonalSuggestion, len(items))
	var examples []domain.ExistingSummary
	if ps, ok := s.repo.(personalStore); ok && len(items) > 0 {
		tokenSets := make([][]string, len(items))
		for i, it := range items {
			tokenSets[i] = questiontext.SortedTokens(it.Content)
		}
		if found, err := ps.FindSimilarClassified(ctx, ownerID, tokenSets, 5); err == nil {
			seen := map[uuid.UUID]struct{}{}
			for i := range items {
				suggestions[i] = SuggestFromNeighbours(found[i])
				for _, n := range found[i] {
					if _, dup := seen[n.ID]; dup || n.Similarity < minNeighbourSimilarity || len(examples) >= 30 {
						continue
					}
					seen[n.ID] = struct{}{}
					tid, tname, tpath := n.TopicID, n.TopicName, n.TopicPath
					examples = append(examples, domain.ExistingSummary{
						ID: n.ID, Content: n.Content, Tags: n.Tags, TopicID: &tid, TopicName: &tname, TopicPath: &tpath,
						Difficulty: n.Difficulty, QuestionType: n.QuestionType,
					})
				}
			}
		}
	}
	basis := make(map[uuid.UUID]string, len(items))

	if s.classifier != nil && len(items) > 0 && len(topics) > 0 {
		aiCandidates := make([]ai.BankClassifyCandidate, 0, len(items))
		for _, item := range items {
			aiCandidates = append(aiCandidates, ai.BankClassifyCandidate{
				CoreQuestionID: item.CoreQuestionID,
				Content:        item.Content,
			})
		}
		if aiRes, err := s.classifier.ClassifyAndCheck(s.withClassifyChoices(ctx, ownerID), aiCandidates, topics, examples, framework, retrievedChunks); err == nil {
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
				if items[i].TopicID != nil || items[i].Difficulty != nil {
					basis[items[i].CoreQuestionID] = "ai"
				}
			}
		}
	}

	// Personal suggestions win over the AI when the neighbours agree strongly, and fill gaps otherwise.
	for i := range items {
		sg := suggestions[i]
		used := false
		if sg.Topic != nil && (sg.Strong || items[i].TopicID == nil) {
			if t, exists := topicMap[sg.Topic.TopicID]; exists {
				tid, tname, tpath := t.ID, t.Name, t.Path
				items[i].TopicID, items[i].TopicName, items[i].TopicPath = &tid, &tname, &tpath
				used = true
			}
		}
		if sg.QuestionType != nil && (sg.Strong || items[i].QuestionType == nil) {
			items[i].QuestionType = sg.QuestionType
			used = true
		}
		if sg.Difficulty != nil && (sg.Strong || items[i].Difficulty == nil) {
			items[i].Difficulty = sg.Difficulty
			reasons[items[i].CoreQuestionID] = "Matches how you classified " + strconv.Itoa(sg.Count) + " similar question(s) in your bank"
			used = true
		}
		if len(sg.Tags) > 0 {
			items[i].Tags = questiontext.MergeTags(sg.Tags, items[i].Tags)
			used = true
		}
		if used {
			basis[items[i].CoreQuestionID] = "your_bank"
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
			Basis:            basisOrRules(basis[it.CoreQuestionID]),
			SimilarCount:     similarCount(basis[it.CoreQuestionID], suggestions, items, it.CoreQuestionID),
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

// containsKeyword matches a keyword at the start of a word, and a short one only as a whole word (or its
// plural): "ai" is not in "explain" or "details", and "rest" is not in "restore".
func containsKeyword(text, keyword string) bool {
	for from := 0; ; {
		i := strings.Index(text[from:], keyword)
		if i < 0 {
			return false
		}
		start := from + i
		end := start + len(keyword)
		from = start + 1
		if start > 0 && isWordByte(text[start-1]) {
			continue
		}
		if len(keyword) > 5 {
			return true
		}
		if end < len(text) && text[end] == 's' {
			end++
		}
		if end == len(text) || !isWordByte(text[end]) {
			return true
		}
	}
}

func isWordByte(b byte) bool { return b >= 'a' && b <= 'z' || b >= '0' && b <= '9' }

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
				if containsKeyword(lower, kw) {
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
		return domain.BulkSaveConfirmResult{}, invalid("items must contain 1 to 100 entries")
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
			diff, err := s.validateDifficulty(ctx, ownerID, item.Difficulty)
			if err != nil {
				return domain.BulkSaveConfirmResult{}, err
			}
			item.Difficulty = diff
		}
		if item.HasQuestionType {
			qt, err := s.validateQuestionType(ctx, ownerID, item.QuestionType)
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
	var saved []string
	var savedAt []int
	for i, item := range normalized {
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
		if item.Action != domain.ActionMergeTags {
			saved, savedAt = append(saved, src.Content), append(savedAt, i)
		}
		if src.ExpectedAnswer != nil && textsafe.LooksLikeInjection(*src.ExpectedAnswer) {
			return domain.BulkSaveConfirmResult{}, invalid("expected answer contains unsafe instructions")
		}
	}
	if err := scope.Refuse(ctx, s.scope, saved, func(i int) string { return fmt.Sprintf("items.%d", savedAt[i]) }); err != nil {
		return domain.BulkSaveConfirmResult{}, err
	}

	idem, _ := s.repo.(idempotencyStore)
	if in.IdempotencyKey != "" {
		if n := len(in.IdempotencyKey); n < 8 || n > 100 {
			return domain.BulkSaveConfirmResult{}, invalid("Idempotency-Key must be 8 to 100 characters")
		}
		if idem != nil {
			if prior, found, err := idem.LoadIdempotentConfirm(ctx, ownerID, in.IdempotencyKey); err != nil {
				return domain.BulkSaveConfirmResult{}, err
			} else if found {
				return prior, nil
			}
		}
	}
	// FR-S09: items whose source changed since the preview are not saved; they fail as failed_stale.
	var staleOutcomes []domain.BulkSaveOutcome
	if ps, ok := s.repo.(previewStore); ok {
		if err := replaceOnlyMatched(ctx, ps, ownerID, in.PostingID, in.PreviewID, normalized); err != nil {
			return domain.BulkSaveConfirmResult{}, err
		}
	}
	if ps, ok := s.repo.(previewStore); ok && in.PreviewID != nil {
		hashes, found, err := ps.LoadPreviewHashes(ctx, ownerID, in.PostingID, *in.PreviewID)
		if err != nil {
			return domain.BulkSaveConfirmResult{}, err
		}
		if !found {
			return domain.BulkSaveConfirmResult{}, apperror.New(apperror.CodeQuestionBankStale, "the preview expired; run it again before saving")
		}
		fresh := normalized[:0:0]
		for _, item := range normalized {
			src := sources[item.CoreQuestionID]
			if want, ok := hashes[item.CoreQuestionID.String()]; ok && item.Action != domain.ActionSkip && want != sourceHash(src.Content, src.ExpectedAnswer) {
				staleOutcomes = append(staleOutcomes, domain.BulkSaveOutcome{CoreQuestionID: item.CoreQuestionID, Status: domain.OutcomeFailedStale})
				continue
			}
			fresh = append(fresh, item)
		}
		normalized = fresh
	}
	var result domain.BulkSaveConfirmResult
	if len(normalized) > 0 {
		var err error
		result, err = s.repo.BulkSaveConfirm(ctx, ownerID, domain.BulkSaveConfirmInput{
			PostingID: in.PostingID,
			Items:     normalized,
		})
		if err != nil {
			return domain.BulkSaveConfirmResult{}, err
		}
	} else if summary, err := s.repo.Summary(ctx, ownerID); err == nil {
		result.Summary = summary
	}
	if len(staleOutcomes) > 0 {
		result.Outcomes = append(result.Outcomes, staleOutcomes...)
		result.FailedCount += len(staleOutcomes)
	}
	if in.IdempotencyKey != "" && idem != nil {
		// Best effort: a failed store only means a retry re-runs, and re-running is safe (duplicates are blocked).
		_ = idem.StoreIdempotentConfirm(ctx, ownerID, in.IdempotencyKey, result)
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankOwner(ownerID), cache.NSRubricsOwner(ownerID))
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
		return "", refuse("content must be valid UTF-8", "content", apperror.ReasonInvalid)
	}
	if strings.ContainsRune(raw, 0) {
		return "", refuse("content must not contain null characters", "content", apperror.ReasonInvalid)
	}
	cleaned := textsafe.CleanContent(raw)
	n := utf8.RuneCountInString(cleaned)
	if n < 1 || n > domain.MaxQuestionRunes {
		issue := apperror.TooLong("content", domain.MaxQuestionRunes)
		if n < 1 {
			issue = apperror.Field("content", apperror.ReasonRequired)
		}
		return "", apperror.New(apperror.CodeQuestionContentLength, "content must contain 1 to 1000 characters").WithFields(issue)
	}
	if textsafe.LooksLikeInjection(cleaned) {
		return "", refuse("content contains unsafe instructions", "content", apperror.ReasonUnsafe)
	}
	if !textsafe.Meaningful(cleaned, 10) {
		return "", refuse("content must be a question", "content", apperror.ReasonTooShort)
	}
	return cleaned, nil
}

// minAnswerRunes is the shortest reference answer, the same floor generated answers have.
const minAnswerRunes = 10

func validateOptionalExpectedAnswer(raw *string) (*string, error) {
	if raw == nil {
		return nil, nil
	}
	if !utf8.ValidString(*raw) {
		return nil, refuse("expected answer must be valid UTF-8", "expected_answer", apperror.ReasonInvalid)
	}
	if strings.ContainsRune(*raw, 0) {
		return nil, refuse("expected answer must not contain null characters", "expected_answer", apperror.ReasonInvalid)
	}
	cleaned := textsafe.CleanContent(*raw)
	if cleaned == "" {
		return nil, nil
	}
	// The grader compares answers with this text: "x" gives it nothing.
	if !textsafe.Meaningful(cleaned, minAnswerRunes) {
		return nil, refuse("expected answer is too short", "expected_answer", apperror.ReasonTooShort)
	}
	if textsafe.LooksLikeInjection(cleaned) {
		return nil, refuse("expected answer contains unsafe instructions", "expected_answer", apperror.ReasonUnsafe)
	}
	return &cleaned, nil
}

func validateTags(raw []string) ([]string, error) {
	tags, err := questiontext.NormalizeTags(raw)
	if err != nil {
		switch {
		case errors.Is(err, questiontext.ErrTooManyTags):
			return nil, apperror.Invalid("at most 10 tags are allowed",
				apperror.FieldIssue{Field: "tags", Reason: apperror.ReasonTooMany, Params: map[string]int{"max": 10}})
		case errors.Is(err, questiontext.ErrTagUnsafe):
			return nil, refuse("tag contains unsafe instructions", "tags", apperror.ReasonUnsafe)
		default:
			return nil, refuse("each tag must be 1 to 32 valid characters", "tags", apperror.ReasonInvalid)
		}
	}
	return tags, nil
}

// validateOptionKey lower-cases and checks one stored key; blank clears the value.
func validateOptionKey(raw *string, allowed func(string) bool, label string) (*string, error) {
	if raw == nil {
		return nil, nil
	}
	val := strings.ToLower(strings.TrimSpace(*raw))
	if val == "" {
		return nil, nil
	}
	if !allowed(val) {
		return nil, refuse(label+" is not one of your configured values", label, apperror.ReasonInvalid)
	}
	return &val, nil
}

func (s *Service) normalizeListQuery(ctx context.Context, ownerID uuid.UUID, q domain.ListQuery) (domain.ListQuery, error) {
	if q.Status == "" {
		q.Status = domain.StatusActive
	}
	switch q.Status {
	case domain.StatusActive, domain.StatusNeedsAttention:
	default:
		return domain.ListQuery{}, invalid("status must be active or needs_attention")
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
		d, err := s.validateDifficulty(ctx, ownerID, &q.Difficulty)
		if err != nil {
			return domain.ListQuery{}, err
		}
		if d != nil {
			q.Difficulty = *d
		}
	}

	if q.QuestionType != "" {
		qt, err := s.validateQuestionType(ctx, ownerID, &q.QuestionType)
		if err != nil {
			return domain.ListQuery{}, err
		}
		if qt != nil {
			q.QuestionType = *qt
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

func basisOrRules(b string) string {
	if b == "" {
		return "rules"
	}
	return b
}

func similarCount(b string, sg []PersonalSuggestion, items []domain.BulkSavePreviewItem, id uuid.UUID) int {
	if b != "your_bank" {
		return 0
	}
	for i := range items {
		if items[i].CoreQuestionID == id {
			return sg[i].Count
		}
	}
	return 0
}

// RenameCustomTopic renames a topic the recruiter created.
func (s *Service) RenameCustomTopic(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID, name string) (domain.Topic, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Topic{}, err
	}
	clean := strings.TrimSpace(textsafe.SanitizeOutput(name))
	if clean == "" || utf8.RuneCountInString(clean) > 80 {
		return domain.Topic{}, apperror.New(apperror.CodeQuestionTopicNameLength, "topic name must be 1 to 80 characters").WithFields(topicNameIssue(clean))
	}
	ed, ok := s.repo.(topicEditor)
	if !ok {
		return domain.Topic{}, invalid("topic editing is not available")
	}
	topic, err := ed.RenameCustomTopic(ctx, ownerID, id, clean)
	if err != nil {
		return domain.Topic{}, err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankOwner(ownerID))
	}
	return topic, nil
}

// DeleteCustomTopic deletes a topic the recruiter created, when it is empty.
func (s *Service) DeleteCustomTopic(ctx context.Context, ownerID uuid.UUID, role string, id uuid.UUID) error {
	if err := requireRecruiter(role); err != nil {
		return err
	}
	ed, ok := s.repo.(topicEditor)
	if !ok {
		return invalid("topic editing is not available")
	}
	if err := ed.DeleteCustomTopic(ctx, ownerID, id); err != nil {
		return err
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankOwner(ownerID))
	}
	return nil
}

// replaceOnlyMatched refuses a replace or merge into any question the preview did not offer, so a client bug or
// a hand-made request cannot overwrite an unrelated question.
func replaceOnlyMatched(ctx context.Context, ps previewStore, ownerID, postingID uuid.UUID, previewID *uuid.UUID, items []domain.BulkSaveConfirmItem) error {
	writes := func(item domain.BulkSaveConfirmItem) bool {
		return item.Action == domain.ActionReplaceOld || item.Action == domain.ActionMergeTags
	}
	if !slices.ContainsFunc(items, writes) {
		return nil
	}
	var targets map[uuid.UUID]uuid.UUID
	if previewID != nil {
		var err error
		if targets, err = ps.LoadPreviewTargets(ctx, ownerID, postingID, *previewID); err != nil {
			return err
		}
	}
	for _, item := range items {
		if writes(item) && (item.TargetID == nil || targets[item.CoreQuestionID] != *item.TargetID) {
			return invalid("only the question the preview matched can be replaced or merged; run the preview again")
		}
	}
	return nil
}
