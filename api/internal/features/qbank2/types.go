// Package qbank2 implements Question Bank 2.0 (spec/SPEC-question-bank-v2.md): work-item questions with keys,
// managed labels, custom fields, dynamic filters, history, links and SaaS entitlements. It sits next to the
// reusablebank package and shares its table; creation, duplicate detection and capacity stay there.
package qbank2

import (
	"time"

	"github.com/google/uuid"
)

// System statuses of a work item. draft/ready are derived from completeness; archived mirrors is_active=false.
// An account can add custom statuses (a stored status_key) that take the place of draft/ready while the question is active.
const (
	StatusDraft    = "draft"
	StatusReady    = "ready"
	StatusArchived = "archived"
)

// Label is a managed, coloured label.
type Label struct {
	ID          uuid.UUID  `json:"id" format:"uuid"`
	Name        string     `json:"name"`
	Slug        string     `json:"slug"`
	Color       string     `json:"color"`
	Description *string    `json:"description,omitempty"`
	System      bool       `json:"system"`
	ArchivedAt  *time.Time `json:"archived_at,omitempty"`
	UsageCount  int64      `json:"usage_count"`
}

// LabelRef is the compact label shape embedded in a question.
type LabelRef struct {
	ID    uuid.UUID `json:"id" format:"uuid"`
	Name  string    `json:"name"`
	Slug  string    `json:"slug"`
	Color string    `json:"color"`
}

// WorkItem is one Question Bank question presented as a work item.
type WorkItem struct {
	ID                uuid.UUID      `json:"id" format:"uuid"`
	Key               string         `json:"key"`
	Number            int64          `json:"number"`
	Status            string         `json:"status"`     // archived, a custom status key, ready or draft (in that order)
	StatusKey         *string        `json:"status_key"` // the custom status chosen on purpose; null means automatic
	SourceType        string         `json:"source_type"`
	Content           string         `json:"content"`
	ExpectedAnswer    *string        `json:"expected_answer"`
	Labels            []LabelRef     `json:"labels"`
	TopicID           *uuid.UUID     `json:"topic_id" format:"uuid"`
	TopicName         *string        `json:"topic_name"`
	TopicPath         *string        `json:"topic_path"`
	LevelID           *uuid.UUID     `json:"level_id" format:"uuid"`
	LevelName         *string        `json:"level_name"`
	Difficulty        *string        `json:"difficulty"`
	QuestionType      *string        `json:"question_type"`
	RubricID          *uuid.UUID     `json:"rubric_id" format:"uuid"`
	RubricName        *string        `json:"rubric_name"`
	RubricNeedsUpdate bool           `json:"rubric_needs_update"`
	AnswerMissing     bool           `json:"answer_missing"`
	ReadyForImport    bool           `json:"ready_for_import"`
	NeedsAttention    bool           `json:"needs_attention"`
	AnswerTimeSeconds *int32         `json:"answer_time_seconds"`
	FollowUpProbes    []string       `json:"follow_up_probes"`
	RedFlags          []string       `json:"red_flags"`
	PrivateNotes      *string        `json:"private_notes"`
	Clarification     *string        `json:"clarification"` // KAN-414: what a recruitment Candidate hears when they ask to clarify the question
	CustomFields      map[string]any `json:"custom_fields"`
	ImportCount       int32          `json:"import_count"`
	LastImportedAt    *time.Time     `json:"last_imported_at"`
	PostingsUsing     int64          `json:"postings_using"`
	ArchivedAt        *time.Time     `json:"archived_at"`
	ArchiveReason     *string        `json:"archive_reason"`
	ArchiveNote       *string        `json:"archive_note"`
	CreatedAt         time.Time      `json:"created_at"`
	UpdatedAt         time.Time      `json:"updated_at"`
}

// Event is one entry of a question's activity history.
type Event struct {
	ID        int64     `json:"id"`
	Type      string    `json:"type"`
	Field     *string   `json:"field"`
	OldValue  any       `json:"old_value"`
	NewValue  any       `json:"new_value"`
	CreatedAt time.Time `json:"created_at"`
}

// Version is a snapshot of the gradable content of a question.
type Version struct {
	Version        int       `json:"version"`
	Content        string    `json:"content"`
	ExpectedAnswer *string   `json:"expected_answer"`
	RubricID       *string   `json:"rubric_id"`
	CreatedAt      time.Time `json:"created_at"`
}

// Link relates two questions.
type Link struct {
	ID        uuid.UUID `json:"id" format:"uuid"`
	Type      string    `json:"type" enums:"variant_of,follow_up_of,duplicates,replaces"`
	Direction string    `json:"direction" enums:"outgoing,incoming"`
	Other     LinkedQ   `json:"other"`
	CreatedAt time.Time `json:"created_at"`
}

// LinkedQ is the short form of a linked question.
type LinkedQ struct {
	ID      uuid.UUID `json:"id" format:"uuid"`
	Key     string    `json:"key"`
	Content string    `json:"content"`
	Status  string    `json:"status"`
}

// FieldDefinition is a custom field definition.
type FieldDefinition struct {
	ID         uuid.UUID     `json:"id" format:"uuid"`
	Key        string        `json:"key"`
	Name       string        `json:"name"`
	Type       string        `json:"type" enums:"text,number,select,multi_select,date,boolean,url"`
	Options    []FieldOption `json:"options"`
	Required   bool          `json:"required"`
	System     bool          `json:"system"`
	ArchivedAt *time.Time    `json:"archived_at,omitempty"`
	Position   int           `json:"position"`
}

// FieldOption is one choice of a select field. Questions store the ID, never the label.
type FieldOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Color string `json:"color,omitempty"`
	// Depth is the level in a tree (topics only): 1 for a top-level topic.
	Depth int `json:"depth,omitempty"`
}

// SavedFilter is a named filter with sort and visible columns.
type SavedFilter struct {
	ID        uuid.UUID `json:"id" format:"uuid"`
	Name      string    `json:"name"`
	Filter    any       `json:"filter"`
	Sort      any       `json:"sort"`
	Columns   any       `json:"columns"`
	IsStarred bool      `json:"is_starred"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// PatchInput is the extended PATCH body. A nil pointer or Set flag false means "leave unchanged".
type PatchInput struct {
	ExpectedUpdatedAt time.Time

	Content *string

	SetExpectedAnswer bool
	ExpectedAnswer    *string
	SetRubric         bool
	RubricID          *uuid.UUID
	SetTopic          bool
	TopicID           *uuid.UUID
	SetLevel          bool
	LevelID           *uuid.UUID
	SetDifficulty     bool
	Difficulty        *string
	SetQuestionType   bool
	QuestionType      *string
	SetStatus         bool
	StatusKey         *string

	SetLabels bool
	LabelIDs  []uuid.UUID

	SetAnswerTime bool
	AnswerTime    *int32
	SetProbes     bool
	Probes        []string
	SetRedFlags   bool
	RedFlags      []string
	SetNotes      bool
	Notes         *string
	// SetClarification with a nil or blank Clarification clears the approved explanation.
	SetClarification bool
	Clarification    *string

	CustomFields map[string]any // merged by key; a nil value clears the field

	IsActive      *bool
	ArchiveReason *string
	ArchiveNote   *string
}

// BulkOutcome is the per-item result of a bulk action.
type BulkOutcome struct {
	ID        uuid.UUID  `json:"id" format:"uuid"`
	Key       string     `json:"key,omitempty"`
	Outcome   string     `json:"outcome"`
	UpdatedAt *time.Time `json:"updated_at,omitempty"`
	Message   string     `json:"message,omitempty"`
	Existing  *LinkedQ   `json:"existing,omitempty"`
}

// BulkResult is the response of a bulk action.
type BulkResult struct {
	Items []BulkOutcome `json:"items"`
}

// Entitlement is one effective limit of the current user.
type Entitlement struct {
	Key         string     `json:"key"`
	Value       any        `json:"value"`
	Source      string     `json:"source" enums:"override,account_config,plan,system,fallback"`
	Description string     `json:"description"`
	Usage       *int64     `json:"usage,omitempty"`
	ExpiresAt   *time.Time `json:"expires_at,omitempty"`
	// Purchased is the part of Value bought with coins; the rest comes from the source above.
	Purchased *int64 `json:"purchased,omitempty"`
}
