// Package domain defines the models, constants, and contracts for the private reusable Question Bank (WS-1A).
package domain

import (
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/google/uuid"
)

const (
	// MaxActiveQuestions is the fallback per-owner active Question Bank capacity limit
	// when neither user_configs nor business_settings specifies one.
	MaxActiveQuestions = 100
	// MaxBulkSaveItems caps how many posting questions can be previewed or confirmed in one request.
	MaxBulkSaveItems = 100
	// DefaultPageLimit and MaxPageLimit bound offset-paginated Question Bank list reads.
	DefaultPageLimit = 20
	MaxPageLimit     = 100
	// MaxNearDupCandidates bounds the GIN-indexed DB pre-filter for lexical Jaccard scoring.
	MaxNearDupCandidates = 25

	MaxQuestionRunes       = 1000
	MaxExpectedAnswerRunes = 1000
	MaxExpectedAnswerWords = 100
)

const (
	SourceManual            = "manual"
	SourceJobPosting        = "job_posting"
	SourcePracticeInterview = "practice_interview"
)

const (
	DifficultyEasy   = "easy"
	DifficultyMedium = "medium"
	DifficultyHard   = "hard"
)

const (
	QuestionTypeConceptual     = "conceptual"
	QuestionTypePractical      = "practical"
	QuestionTypeDebugging      = "debugging"
	QuestionTypeProblemSolving = "problem_solving"
	QuestionTypeSystemDesign   = "system_design"
	QuestionTypeBehavioral     = "behavioral"
)

const (
	StatusActive         = "active"
	StatusArchived       = "archived"
	StatusNeedsAttention = "needs_attention"
)

const (
	SortUpdatedDesc = "updated_desc"
	SortCreatedDesc = "created_desc"
	SortMostUsed    = "most_used"
)

const (
	MatchNew               = "new"
	MatchExactDuplicate    = "exact_duplicate"
	MatchSimilar           = "similar"
	MatchSemanticDuplicate = "semantic_duplicate"
)

const (
	ActionSaveNew    = "save_new"
	ActionSkip       = "skip"
	ActionReplaceOld = "replace_old"
	ActionMergeTags  = "merge_tags"
)

const (
	OutcomeSaved                   = "saved"
	OutcomeReplaced                = "replaced"
	OutcomeMerged                  = "merged"
	OutcomeSkippedDuplicate        = "skipped_duplicate"
	OutcomeSkippedCapacityLimit    = "skipped_capacity_limit"
	OutcomeFailedStale             = "failed_stale"
	OutcomeFailedDuplicateConflict = "failed_duplicate_conflict"
	OutcomeFailedInvalidRubric     = "failed_invalid_rubric"
)

// Topic is one node in the 4-tier hierarchical Question Bank taxonomy
// (1=Domain, 2=Track, 3=Technology, 4=Subtopic).
type Topic struct {
	ID            uuid.UUID  `json:"id" format:"uuid"`
	ParentID      *uuid.UUID `json:"parent_id" format:"uuid"`
	Depth         int16      `json:"depth"`
	Slug          string     `json:"slug"`
	Name          string     `json:"name"`
	Path          string     `json:"path"`
	IsCustom      bool       `json:"is_custom"`
	QuestionCount int64      `json:"question_count"`
}

// Question is one private reusable Question Bank template owned by a Recruiter.
type Question struct {
	ID                uuid.UUID  `json:"id" format:"uuid"`
	SourceType        string     `json:"source_type" enums:"manual,job_posting,practice_interview"`
	Content           string     `json:"content"`
	Tags              []string   `json:"tags"`
	TopicID           *uuid.UUID `json:"topic_id" format:"uuid"`
	TopicName         *string    `json:"topic_name"`
	TopicPath         *string    `json:"topic_path"`
	LevelID           *uuid.UUID `json:"level_id" format:"uuid"`
	LevelName         *string    `json:"level_name"`
	Difficulty        *string    `json:"difficulty" enums:"easy,medium,hard"`
	QuestionType      *string    `json:"question_type" enums:"conceptual,practical,debugging,problem_solving,system_design,behavioral"`
	RubricID          *uuid.UUID `json:"rubric_id" format:"uuid"`
	RubricName        *string    `json:"rubric_name"`
	ExpectedAnswer    *string    `json:"expected_answer"`
	IsActive          bool       `json:"is_active"`
	RubricNeedsUpdate bool       `json:"rubric_needs_update"`
	AnswerMissing     bool       `json:"answer_missing"`
	ReadyForImport    bool       `json:"ready_for_import"`
	ImportCount       int32      `json:"import_count"`
	LastImportedAt    *time.Time `json:"last_imported_at"`
	CreatedAt         time.Time  `json:"created_at"`
	UpdatedAt         time.Time  `json:"updated_at"`
}

// ExistingSummary carries the existing active Bank item returned inside 409 duplicate/similar error details
// and bulk-save preview responses so the UI can render side-by-side comparisons without an extra GET call.
type ExistingSummary struct {
	ID             uuid.UUID  `json:"id" format:"uuid"`
	Content        string     `json:"content"`
	RubricID       *uuid.UUID `json:"rubric_id" format:"uuid"`
	ExpectedAnswer *string    `json:"expected_answer"`
	Tags           []string   `json:"tags"`
	TopicID        *uuid.UUID `json:"topic_id,omitempty" format:"uuid"`
	TopicName      *string    `json:"topic_name,omitempty"`
	TopicPath      *string    `json:"topic_path,omitempty"`
	LevelID        *uuid.UUID `json:"level_id" format:"uuid"`
	Difficulty     *string    `json:"difficulty"`
	QuestionType   *string    `json:"question_type,omitempty"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

// DuplicateConflictDetails is attached to 409 QUESTION_BANK_DUPLICATE_ACTIVE and QUESTION_BANK_SIMILAR_FOUND errors.
type DuplicateConflictDetails struct {
	Existing        ExistingSummary `json:"existing"`
	SimilarityScore float64         `json:"similarity_score"`
}

// CapacityConflictDetails is attached to 409 QUESTION_BANK_CAPACITY_REACHED errors.
type CapacityConflictDetails struct {
	ActiveCount    int64 `json:"active_count"`
	MaxCapacity    int   `json:"max_capacity"`
	RemainingSlots int64 `json:"remaining_slots"`
	RequestedNew   int   `json:"requested_new"`
}

// Summary holds single-request tab badge counts and capacity metadata for the owner's Question Bank.
type Summary struct {
	ActiveCount         int64 `json:"active_count"`
	ArchivedCount       int64 `json:"archived_count"`
	NeedsAttentionCount int64 `json:"needs_attention_count"`
	MaxCapacity         int   `json:"max_capacity"`
}

// ListResult is the response payload of GET /recruiter/question-bank.
type ListResult struct {
	Items      []Question          `json:"items"`
	Pagination response.Pagination `json:"pagination"`
	Summary    Summary             `json:"summary"`
}

// ListQuery holds the normalized filters, sort, and pagination of GET /recruiter/question-bank.
type ListQuery struct {
	Status       string
	ReadyOnly    bool
	Search       string
	Tags         []string
	TopicPath    string
	LevelID      *uuid.UUID
	Difficulty   string
	QuestionType string
	RubricID     *uuid.UUID
	MetricIDs    []uuid.UUID
	Sort         string
	Limit        int32
	Offset       int32
}

// CreateInput holds the normalized inputs of POST /recruiter/question-bank.
type CreateInput struct {
	Content        string
	NormalizedHash string
	SearchTokens   []string
	Tags           []string
	TopicID        *uuid.UUID
	LevelID        *uuid.UUID
	Difficulty     *string
	QuestionType   *string
	RubricID       *uuid.UUID
	ExpectedAnswer *string
	AllowSimilar   bool
}

// UpdatePatch holds the fields to change on PATCH /recruiter/question-bank/:id.
// Pointer/flag pairs distinguish omitted fields from explicit JSON null clears.
type UpdatePatch struct {
	ExpectedUpdatedAt time.Time
	Content           *string
	NormalizedHash    *string
	SearchTokens      []string
	SetTags           bool
	Tags              []string
	SetTopic          bool
	TopicID           *uuid.UUID
	SetLevel          bool
	LevelID           *uuid.UUID
	SetDifficulty     bool
	Difficulty        *string
	SetQuestionType   bool
	QuestionType      *string
	SetRubric         bool
	RubricID          *uuid.UUID
	SetExpectedAnswer bool
	ExpectedAnswer    *string
	IsActive          *bool
}

// HasContentOrMetadataChanges reports whether the patch edits anything other than is_active.
func (p UpdatePatch) HasContentOrMetadataChanges() bool {
	return p.Content != nil || p.SetTags || p.SetTopic || p.SetLevel || p.SetDifficulty || p.SetQuestionType || p.SetRubric || p.SetExpectedAnswer
}

// NearDupCandidate is one DB pre-filtered active question checked with Go Jaccard similarity.
type NearDupCandidate struct {
	Existing     ExistingSummary
	SearchTokens []string
}

// PostingSourceQuestion is an authoritatively read core_question belonging to a Recruiter's Job Posting.
type PostingSourceQuestion struct {
	CoreQuestionID uuid.UUID
	Content        string
	RubricID       *uuid.UUID
	RubricName     *string
	RubricUsable   bool
	ExpectedAnswer *string
	LevelID        *uuid.UUID
}

// BulkSavePreviewInput is the normalized request for Step 1 bulk-save preview.
type BulkSavePreviewInput struct {
	PostingID       uuid.UUID
	CoreQuestionIDs []uuid.UUID
	Tags            []string
	Difficulty      *string
	// SkipSemantic returns the fast duplicate check (exact + lexical) without waiting for the AI meaning check.
	SkipSemantic bool
}

// BulkSavePreviewItem describes one candidate posting question and its duplicate classification.
type BulkSavePreviewItem struct {
	CoreQuestionID            uuid.UUID        `json:"core_question_id" format:"uuid"`
	Content                   string           `json:"content"`
	RubricID                  *uuid.UUID       `json:"rubric_id" format:"uuid"`
	RubricName                *string          `json:"rubric_name"`
	ExpectedAnswer            *string          `json:"expected_answer"`
	LevelID                   *uuid.UUID       `json:"level_id" format:"uuid"`
	TopicID                   *uuid.UUID       `json:"topic_id" format:"uuid"`
	TopicName                 *string          `json:"topic_name"`
	TopicPath                 *string          `json:"topic_path"`
	Tags                      []string         `json:"tags"`
	Difficulty                *string          `json:"difficulty"`
	QuestionType              *string          `json:"question_type" enums:"conceptual,practical,debugging,problem_solving,system_design,behavioral"`
	Status                    string           `json:"status" enums:"new,exact_duplicate,similar,semantic_duplicate"`
	MatchLayer                string           `json:"match_layer,omitempty" enums:"exact,lexical,semantic"`
	MatchReason               string           `json:"match_reason,omitempty"`
	SimilarityScore           float64          `json:"similarity_score,omitempty"`
	Existing                  *ExistingSummary `json:"existing,omitempty"`
	DuplicateOfCoreQuestionID *uuid.UUID       `json:"duplicate_of_core_question_id,omitempty" format:"uuid"`
	// DuplicateCheckSkipped is true when a detector failed, so this item was not checked for duplicates (N-6).
	DuplicateCheckSkipped bool `json:"duplicate_check_skipped,omitempty"`
}

// BulkSavePreviewResult is returned by POST /recruiter/question-bank/bulk-save/preview.
type BulkSavePreviewResult struct {
	// SemanticStatus is skipped when the AI meaning check was not run yet (ask again without skip_semantic), else done.
	SemanticStatus string `json:"semantic_status" enums:"skipped,done"`
	// PreviewID names the stored snapshot (15 minutes); send it to confirm so changed sources are detected.
	PreviewID *uuid.UUID            `json:"preview_id,omitempty" format:"uuid"`
	Items     []BulkSavePreviewItem `json:"items"`
	Summary   Summary               `json:"summary"`
	Topics    []Topic               `json:"topics,omitempty"`
}

// FrameworkChunk is one indexed RAG knowledge chunk inside a ClassificationFramework.
type FrameworkChunk struct {
	ID             uuid.UUID `json:"id" format:"uuid"`
	FrameworkID    uuid.UUID `json:"framework_id" format:"uuid"`
	ChunkIndex     int32     `json:"chunk_index"`
	SectionTitle   string    `json:"section_title"`
	Content        string    `json:"content"`
	DifficultyHint *string   `json:"difficulty_hint,omitempty" enums:"easy,medium,hard"`
	Keywords       []string  `json:"keywords"`
}

// ClassificationFramework is a pluggable RAG difficulty/classification rubric (e.g., Bloom's Taxonomy, Webb's DOK, Custom).
type ClassificationFramework struct {
	ID          uuid.UUID        `json:"id" format:"uuid"`
	Slug        string           `json:"slug"`
	Name        string           `json:"name"`
	Description string           `json:"description"`
	SourceURL   string           `json:"source_url"`
	RawContent  string           `json:"raw_content,omitempty"`
	IsDefault   bool             `json:"is_default"`
	IsActive    bool             `json:"is_active"`
	ChunkCount  int64            `json:"chunk_count"`
	Chunks      []FrameworkChunk `json:"chunks,omitempty"`
	CreatedAt   time.Time        `json:"created_at"`
	UpdatedAt   time.Time        `json:"updated_at"`
}

// UpsertFrameworkInput carries Admin create/update fields for a system RAG ClassificationFramework.
type UpsertFrameworkInput struct {
	Name        string
	Description string
	SourceURL   string
	RawContent  string
	IsDefault   bool
	IsActive    bool
}

// BulkClassifyInput is the request for on-demand AI categorization (Topic, Question Type, RAG Framework Difficulty, Tags).
type BulkClassifyInput struct {
	PostingID       uuid.UUID
	CoreQuestionIDs []uuid.UUID
	FrameworkID     *uuid.UUID
}

// BulkClassifyItem holds the AI/RAG suggestions for one posting question.
type BulkClassifyItem struct {
	CoreQuestionID   uuid.UUID  `json:"core_question_id" format:"uuid"`
	TopicID          *uuid.UUID `json:"topic_id" format:"uuid"`
	TopicName        *string    `json:"topic_name"`
	TopicPath        *string    `json:"topic_path"`
	QuestionType     *string    `json:"question_type" enums:"conceptual,practical,debugging,problem_solving,system_design,behavioral"`
	Difficulty       *string    `json:"difficulty" enums:"easy,medium,hard"`
	DifficultyReason string     `json:"difficulty_reason,omitempty"`
	Tags             []string   `json:"tags"`
	// Basis says where the suggestion came from: your_bank (similar questions you already classified), ai or rules.
	Basis string `json:"basis" enums:"your_bank,ai,rules"`
	// SimilarCount is how many of your own questions the suggestion was built from (0 unless basis is your_bank).
	SimilarCount int `json:"similar_count"`
}

// BulkClassifyResult is returned by POST /recruiter/question-bank/bulk-save/classify.
type BulkClassifyResult struct {
	FrameworkID   *uuid.UUID         `json:"framework_id,omitempty" format:"uuid"`
	FrameworkName string             `json:"framework_name,omitempty"`
	Items         []BulkClassifyItem `json:"items"`
}

// BulkSaveConfirmItem is one per-item decision submitted in Step 2 bulk-save confirm.
type BulkSaveConfirmItem struct {
	CoreQuestionID    uuid.UUID
	Action            string
	TargetID          *uuid.UUID
	ExpectedUpdatedAt *time.Time
	Tags              []string
	HasTags           bool
	TopicID           *uuid.UUID
	HasTopicID        bool
	LevelID           *uuid.UUID
	HasLevelID        bool
	Difficulty        *string
	HasDifficulty     bool
	QuestionType      *string
	HasQuestionType   bool
}

// BulkSaveConfirmInput is the normalized request for Step 2 bulk-save confirm.
type BulkSaveConfirmInput struct {
	PostingID uuid.UUID
	// PreviewID (optional): the snapshot this confirm refers to; items whose source changed since then fail as failed_stale.
	PreviewID *uuid.UUID
	// IdempotencyKey (optional, 8-100 chars): a repeat of the same key by the same owner returns the first response.
	IdempotencyKey string
	Items          []BulkSaveConfirmItem
}

// BulkSaveOutcome reports the atomic outcome for one item in bulk-save confirm.
type BulkSaveOutcome struct {
	CoreQuestionID uuid.UUID  `json:"core_question_id" format:"uuid"`
	Status         string     `json:"status" enums:"saved,replaced,merged,skipped_duplicate,skipped_capacity_limit,failed_stale,failed_duplicate_conflict,failed_invalid_rubric"`
	QuestionID     *uuid.UUID `json:"question_id,omitempty" format:"uuid"`
}

// BulkSaveConfirmResult is returned by POST /recruiter/question-bank/bulk-save/confirm.
type BulkSaveConfirmResult struct {
	Outcomes      []BulkSaveOutcome `json:"outcomes"`
	SavedCount    int               `json:"saved_count"`
	ReplacedCount int               `json:"replaced_count"`
	MergedCount   int               `json:"merged_count"`
	SkippedCount  int               `json:"skipped_count"`
	FailedCount   int               `json:"failed_count"`
	Summary       Summary           `json:"summary"`
}

// ExpectedAnswerValid reports whether an expected answer is non-empty and within length/word bounds.
func ExpectedAnswerValid(answer *string) bool {
	if answer == nil {
		return false
	}
	trimmed := strings.TrimSpace(*answer)
	return trimmed != "" &&
		utf8.RuneCountInString(*answer) <= MaxExpectedAnswerRunes &&
		len(strings.Fields(trimmed)) <= MaxExpectedAnswerWords
}

// Neighbour is one of the owner's own classified questions that resembles a question being classified.
type Neighbour struct {
	ID           uuid.UUID
	Content      string
	TopicID      uuid.UUID
	TopicName    string
	TopicPath    string
	QuestionType *string
	Difficulty   *string
	Tags         []string
	Tokens       []string
	Similarity   float64 // Jaccard of the token sets, 0..1
}
