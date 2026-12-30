package domain

import (
	"time"

	"github.com/google/uuid"
)

// MaxInterviewDurationMinutes caps the estimated duration entered by recruiters.
const MaxInterviewDurationMinutes = 120

// The window a Candidate has after CV approval, in hours: the default and the range a Recruiter may set.
const (
	DefaultInterviewWindowHours int32 = 24
	MinInterviewWindowHours     int32 = 1
	MaxInterviewWindowHours     int32 = 14 * 24
)

// EarlyStopDisabled is the early_stop_run that turns the early stop off for a posting's interviews. NULL
// (nil) uses the interview's default run; any other value is a run of 1 to the posting's core question count.
const EarlyStopDisabled int32 = -1

// Bounds for a Job Posting's soft Question Pool Target and hard core-question bank cap.
const (
	MinTargetQuestionCount = 1
	MaxTargetQuestionCount = 100
	MaxQuestionBankSize    = 100
)

// Status mirrors the frozen job_posting_status enum. A posting is created pending and stays in
// preparation until the Recruiter submits it; Admin approval opens intake.
type Status string

const (
	StatusPending      Status = "pending"
	StatusOpen         Status = "open"
	StatusIntakeClosed Status = "intake_closed"
	StatusClosed       Status = "closed"
	StatusRejected     Status = "rejected"
)

func (s Status) Valid() bool {
	switch s {
	case StatusPending, StatusOpen, StatusIntakeClosed, StatusClosed, StatusRejected:
		return true
	}
	return false
}

// Level is a levels row name. It describes the job, not the interview difficulty.
type Level string

const (
	Intern Level = "intern"
	Junior Level = "junior"
	Mid    Level = "mid"
	Senior Level = "senior"
	Lead   Level = "lead"
)

func (s Level) Valid() bool {
	switch s {
	case Intern, Junior, Mid, Senior, Lead:
		return true
	}
	return false
}

// RequirementType mirrors the frozen requirement_type enum.
type RequirementType string

const (
	Required  RequirementType = "required"
	Preferred RequirementType = "preferred"
)

// Requirement targets are the same ones the Candidate JD flow stores: a skill category, or one of
// the plain-name domain knowledge list.
var requirementTargets = map[string]bool{
	"programming_language": true, "framework": true, "database": true, "tool": true, "technology": true,
	"other": true, "domain_knowledge": true,
}

func ValidTarget(target string) bool { return requirementTargets[target] }

// The currency a salary range uses. All salaries are in USD.
const (
	CurrencyUSD = "USD"
)

func ValidCurrency(currency string) bool { return currency == CurrencyUSD }

// PostingRequirement is one requirement the Recruiter confirmed in review.
type PostingRequirement struct {
	Name   string          `json:"name"`
	Target string          `json:"target"`
	Type   RequirementType `json:"type"`
}

// Ref is a referenced row shown by name, e.g. the required voice.
type Ref struct {
	ID   uuid.UUID `json:"id"`
	Name *string   `json:"name"`
}

// JobPosting is the owning Recruiter's full view of a posting. RawText is the JD text: read from the
// uploaded PDF, typed by the Recruiter, or the stored text of a posting created before PDF upload;
// HasDocument is true when the JD is a PDF, which GET /job-postings/{id}/document opens.
type JobPosting struct {
	ID           uuid.UUID `json:"id"`
	Title        string    `json:"title"`
	Status       Status    `json:"status"`
	RejectReason *string   `json:"reject_reason"`
	// RejectRuleIDs are the Job Posting Policy rules the active rejection cites; empty otherwise.
	RejectRuleIDs  []string             `json:"reject_rule_ids"`
	RawText        string               `json:"raw_text"`
	HasDocument    bool                 `json:"has_document"`
	SeniorityLevel Level                `json:"seniority_level"`
	Requirements   []PostingRequirement `json:"requirements"`
	// RefinementNote is the Recruiter's optional guidance for question generation.
	RefinementNote string  `json:"refinement_note"`
	Location       *string `json:"location"`
	EmploymentType *string `json:"employment_type"`
	SalaryMin      *int32  `json:"salary_min"`
	SalaryMax      *int32  `json:"salary_max"`
	// SalaryCurrency is always USD.
	SalaryCurrency    string `json:"salary_currency"`
	InterviewDuration *int32 `json:"interview_duration"`
	// InterviewWindowHours is how long a CV-approved Candidate has to complete the interview.
	InterviewWindowHours int32 `json:"interview_window_hours"`
	// EarlyStopRun is how many weak or off-focus core answers in a row end a recruitment interview early:
	// null uses the default (3), -1 turns the early stop off, otherwise 1 to CoreQuestionCount.
	EarlyStopRun   *int32 `json:"early_stop_run"`
	InterviewSlot  *int32 `json:"interview_slot"`
	RequiredAvatar *Ref   `json:"required_avatar"`
	RequiredVoice  *Ref   `json:"required_voice"`
	// CoreQuestionCount shows whether the question bank exists; requirements lock once it does, and
	// the posting can be submitted only with 1 to 100 questions.
	CoreQuestionCount   int64  `json:"core_question_count"`
	TargetQuestionCount *int32 `json:"target_question_count"`
	// ReviewSubmitted separates a pending posting in the Admin queue from one still being prepared.
	ReviewSubmitted   bool       `json:"review_submitted"`
	ReviewWithdrawnAt *time.Time `json:"review_withdrawn_at"`
	CreatedAt         time.Time  `json:"created_at"`
	UpdatedAt         time.Time  `json:"updated_at"`
	// InputWarnings is set only in the response of a create or an edit, and only when a check found something.
	// It is never stored and never part of a later read.
	InputWarnings *InputWarnings `json:"input_warnings,omitempty"`
}

// InputWarnings are non-blocking remarks about what the Recruiter just saved. The save succeeded; the
// generated questions may be poor until the listed requirements are fixed, and an Admin may reject the posting
// for the listed contact details. Both lists are always present, empty when their check found nothing.
type InputWarnings struct {
	// UnrecognizedRequirements lists requirement names, as saved, that do not look like a real skill,
	// technology, tool or domain. The AI check behind it can be off or unavailable; the list is then empty.
	UnrecognizedRequirements []string `json:"unrecognized_requirements"`
	// ContactDetails lists up to MaxContactDetails excerpts of the JD or the location that look like contact
	// details, which rule JP-10 of the Job Posting Policy does not allow. Filled after a create and after an
	// edit that changed the JD or the location. It only warns: the check can be wrong, and an Admin decides.
	ContactDetails []string `json:"contact_details"`
}

// MaxContactDetails is how many excerpts a contact warning lists.
const MaxContactDetails = 5

// Summary is one row of the Recruiter's own posting list.
type Summary struct {
	ID                  uuid.UUID  `json:"id"`
	Title               string     `json:"title"`
	Status              Status     `json:"status"`
	RejectReason        *string    `json:"reject_reason"`
	Location            *string    `json:"location"`
	EmploymentType      *string    `json:"employment_type"`
	InterviewSlot       *int32     `json:"interview_slot"`
	CoreQuestionCount   int64      `json:"core_question_count"`
	TargetQuestionCount *int32     `json:"target_question_count"`
	ReviewSubmitted     bool       `json:"review_submitted"`
	ReviewWithdrawnAt   *time.Time `json:"review_withdrawn_at"`
	CreatedAt           time.Time  `json:"created_at"`
	UpdatedAt           time.Time  `json:"updated_at"`
}

// Record is what the repository stores and returns. ContentPath is the storage key of the JD PDF,
// whose text is StoredText; it is empty for a JD the Recruiter typed, which is StoredText alone. Postings created before PDF upload have no StoredText: their key holds
// the JD as a plain-text object, which the service reads back.
type Record struct {
	JobPosting
	ContentPath string
	StoredText  *string
}

// Document is an uploaded JD PDF and the text read from it. DocumentID is passed to Create or Edit.
//
// ContactDetails holds the same excerpts as InputWarnings.ContactDetails, empty when there are none. They come
// with the upload because the JD of a posting cannot be replaced before a rejection: this is when the
// Recruiter can still choose another file.
type Document struct {
	DocumentID     string   `json:"document_id"`
	RawText        string   `json:"raw_text"`
	ContactDetails []string `json:"contact_details"`
}

// DocumentLink is a short-lived link to open a posting's JD PDF.
type DocumentLink struct {
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expires_at"`
}

// CreateInput holds only client-controlled fields; the owner comes from the session. The JD is either
// DocumentID, an uploaded PDF whose text the service reads (any client RawText is then refused), or RawText,
// typed or pasted by the Recruiter, as for a Role Profile. Exactly one of them is given.
type CreateInput struct {
	Title             string
	DocumentID        string
	RawText           string
	SeniorityLevel    Level
	Requirements      []PostingRequirement
	RefinementNote    string
	Location          *string
	EmploymentType    *string
	SalaryMin         *int32
	SalaryMax         *int32
	SalaryCurrency    string
	InterviewDuration *int32
	// InterviewWindowHours is nil for DefaultInterviewWindowHours.
	InterviewWindowHours *int32
	TargetQuestionCount  *int32
	EarlyStopRun         *int32
	RequiredAvatarID     uuid.UUID
	RequiredVoiceID      uuid.UUID
	// RequirementsChecked: the draft check already read the requirement names, so the save does not warn again.
	RequirementsChecked bool
}

// NewPosting is a validated CreateInput plus the storage key of its PDF, empty for a typed JD.
type NewPosting struct {
	CreateInput
	ContentPath string
}

// NewDocument replaces the JD of a rejected posting: the PDF key and the text read from it, or an empty
// key and the text the Recruiter typed.
type NewDocument struct {
	ContentPath string
	RawText     string
}

// Suggestion is what AI extraction read from a JD, for the Recruiter to review and confirm before
// creating the posting. Nothing is stored. SeniorityLevel is nil when the JD does not say.
type Suggestion struct {
	Title          string               `json:"title"`
	SeniorityLevel *Level               `json:"seniority_level"`
	Requirements   []PostingRequirement `json:"requirements"`
}

// ListFilter narrows the Recruiter's list. A nil field means "no filter"; Statuses matches any of
// the listed statuses, and an empty list means every status.
type ListFilter struct {
	Statuses        []Status
	Search          *string
	Funded          *bool
	ReviewSubmitted *bool
	// Withdrawn selects drafts the Recruiter pulled back from review (true) or every other posting (false).
	Withdrawn *bool
	// Sort is one of ListSorts; empty means updated_desc.
	Sort   string
	Limit  int32
	Offset int32
}

// ListSorts are the orders a Recruiter can list their postings in.
var ListSorts = []string{"updated_desc", "updated_asc", "created_desc", "created_asc", "title_asc", "title_desc"}

// ValidSort reports whether s is an accepted order; the empty string is the default order.
func ValidSort(s string) bool {
	if s == "" {
		return true
	}
	for _, v := range ListSorts {
		if v == s {
			return true
		}
	}
	return false
}

// Quota is how many active (not closed) postings a Recruiter holds and the most they may hold.
type Quota struct {
	Active int64 `json:"active"`
	Limit  int32 `json:"limit"`
}

// SubmissionNotice is what the email to the Admins about a submitted posting needs: the posting, its owner and
// the addresses to tell. It carries no JD text, question or grading data.
type SubmissionNotice struct {
	Title         string
	RecruiterName string
	AdminEmails   []string
}
