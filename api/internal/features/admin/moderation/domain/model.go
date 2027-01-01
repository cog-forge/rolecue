package domain

import (
	"time"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/google/uuid"
)

// PostingStatus mirrors the frozen job_posting_status enum. Admin approval moves pending to open.
type PostingStatus string

const (
	PostingStatusPending      PostingStatus = "pending"
	PostingStatusOpen         PostingStatus = "open"
	PostingStatusIntakeClosed PostingStatus = "intake_closed"
	PostingStatusClosed       PostingStatus = "closed"
	PostingStatusRejected     PostingStatus = "rejected"
)

func (s PostingStatus) Valid() bool {
	switch s {
	case PostingStatusPending, PostingStatusOpen, PostingStatusIntakeClosed, PostingStatusClosed, PostingStatusRejected:
		return true
	}
	return false
}

const MaxRejectReasonRunes = 1000

type Recruiter struct {
	ID    uuid.UUID `json:"id"`
	Name  string    `json:"name"`
	Email string    `json:"email"`
}

// NamedRef is a referenced row shown by name only, e.g. the posting's required voice.
type NamedRef struct {
	ID   uuid.UUID `json:"id"`
	Name *string   `json:"name"`
}

// PostingSummary is one row of the moderation queue.
type PostingSummary struct {
	ID               uuid.UUID     `json:"id"`
	Title            string        `json:"title"`
	Status           PostingStatus `json:"status"`
	Recruiter        Recruiter     `json:"recruiter"`
	CreatedAt        time.Time     `json:"created_at"`
	UpdatedAt        time.Time     `json:"updated_at"`
	SubmissionCount  int32         `json:"submission_count"`
	LastRejectReason *string       `json:"last_reject_reason"`
	IsResubmission   bool          `json:"is_resubmission"`
}

// ReviewPosting is the read-only review view; the Admin can only decide, never edit it. The Admin
// moderates the JD content candidates will read: RawText, or the file ContentPath links to.
type Requirement struct {
	Name   string `json:"name"`
	Target string `json:"target"`
	Type   string `json:"type"`
}

type ReviewQuestion struct {
	ID                uuid.UUID  `json:"id"`
	Content           string     `json:"content"`
	ExpectedAnswer    *string    `json:"expected_answer"`
	RubricID          *uuid.UUID `json:"rubric_id"`
	RubricName        *string    `json:"rubric_name"`
	GradingIncomplete bool       `json:"grading_incomplete"`
	AdminComment      *string    `json:"admin_comment"`
}

type QuestionCommentResult struct {
	QuestionID   uuid.UUID `json:"question_id"`
	AdminComment *string   `json:"admin_comment"`
}

// Decision is an Admin's approval or rejection of a submitted posting.
type Decision struct {
	AdminID uuid.UUID
	// Status is the posting's new status: open for an approval, rejected for a rejection.
	Status PostingStatus
	// SubmissionCount names the submission the Admin read; deciding any other one is refused.
	SubmissionCount int32
	// Reason and RuleIDs are the text and the policy rules of a rejection; an approval has neither.
	Reason  *string
	RuleIDs []string
}

// Recommendation is computed by the backend from the rule results; the model never sets it.
const (
	RecommendApprove = "approve_recommended"
	RecommendReview  = "needs_review"
	RecommendReject  = "reject_recommended"
)

// Results of one policy rule in an AI review.
const (
	CheckPass      = "pass"
	CheckWarning   = "warning"
	CheckViolation = "violation"
	// CheckInsufficientData: the posting or the JD does not hold what the rule needs.
	CheckInsufficientData = "insufficient_data"
	// CheckUnchecked: the model returned no usable result for the rule. It never counts as a pass.
	CheckUnchecked = "unchecked"
)

// Results of comparing one field of the posting with the JD.
const (
	CompareMatch             = "match"
	CompareMismatch          = "mismatch"
	CompareNotInJD           = "not_in_jd"
	CompareDifferentCurrency = "different_currency"
	CompareUnchecked         = "unchecked"
)

// ReviewFields are the compared fields, in the order they are returned.
var ReviewFields = []string{"title", "seniority_level", "salary", "location", "employment_type", "company"}

// PolicyCheck is the result of one Job Posting Policy rule.
type PolicyCheck struct {
	RuleID   string `json:"rule_id"`
	Severity string `json:"severity"`
	Status   string `json:"status"`
	// Evidence is a quote that was found in the posting, or empty.
	Evidence   string `json:"evidence"`
	Suggestion string `json:"suggestion"`
}

// FieldComparison sets one field of the posting beside what the JD says about it.
type FieldComparison struct {
	Field        string `json:"field"`
	PostingValue string `json:"posting_value"`
	JDValue      string `json:"jd_value"`
	Result       string `json:"result"`
}

// Verdicts of one item of the posting against the JD and the policy.
const (
	VerdictSupported     = "supported"
	VerdictNotInJD       = "not_in_jd"
	VerdictContradictsJD = "contradicts_jd"
	VerdictBreaksPolicy  = "breaks_policy"
	VerdictUnclear       = "unclear"
	// VerdictUnchecked: the model returned no usable result for the item. It never counts as a pass.
	VerdictUnchecked = "unchecked"
)

// Kinds of item the second pass of the AI review judges.
const (
	ItemRequirement = "requirement"
	ItemNote        = "refinement_note"
	ItemQuestion    = "question"
	ItemAnswer      = "answer"
)

// ItemCheck is the verdict on one thing the Recruiter created for the posting.
type ItemCheck struct {
	Kind string `json:"kind"`
	// Label is the requirement name, or the question a question or answer verdict is about.
	Label      string     `json:"label,omitempty"`
	Number     int        `json:"number,omitempty"`
	QuestionID *uuid.UUID `json:"question_id,omitempty"`
	Verdict    string     `json:"verdict"`
	RuleID     string     `json:"rule_id,omitempty"`
	Quote      string     `json:"quote,omitempty"`
	JDQuote    string     `json:"jd_quote,omitempty"`
	Reason     string     `json:"reason,omitempty"`
}

// AIReviewTimeout bounds one AI review, fallback providers included. The Admin waits for it on the page.
const AIReviewTimeout = 90 * time.Second

// AIReviewSummary is one AI review of a submitted posting. It only advises: the Admin decides.
type AIReviewSummary struct {
	Recommendation string `json:"recommendation"`
	Summary        string `json:"summary"`
	// Language is the interface language the summary and the suggestions are written in: "en" or "vi".
	Language      string `json:"language"`
	PolicyVersion string `json:"policy_version"`
	// PolicyChecks holds every rule of the policy, in its order.
	PolicyChecks []PolicyCheck `json:"policy_checks"`
	// FieldComparison holds every field of ReviewFields, in its order.
	FieldComparison []FieldComparison `json:"field_comparison"`
	// JDTruncated is true when the JD is longer than the part the AI read; the Admin reads the rest.
	JDTruncated bool `json:"jd_truncated"`
	// ItemChecks holds one verdict per requirement, note, question and reference answer; MissingRequirements the
	// main requirements of the JD that nothing covers. Both are empty on a review stored before they existed.
	ItemChecks          []ItemCheck `json:"item_checks,omitempty"`
	MissingRequirements []string    `json:"missing_requirements,omitempty"`
	// CreatedAt is set when the review is stored.
	CreatedAt time.Time `json:"created_at"`
}

type ReviewPosting struct {
	CompanyName      *string                          `json:"company_name"`
	CompanyWebsite   *string                          `json:"company_website"`
	SeniorityLevel   string                           `json:"seniority_level"`
	RefinementNote   string                           `json:"refinement_note"`
	Requirements     []Requirement                    `json:"requirements"`
	Evaluation       *evaluationdomain.PostingWeights `json:"evaluation"`
	ID               uuid.UUID                        `json:"id"`
	Title            string                           `json:"title"`
	Status           PostingStatus                    `json:"status"`
	RejectReason     *string                          `json:"reject_reason"`
	LastRejectReason *string                          `json:"last_reject_reason"`
	// RejectRuleIDs are the policy rules the active rejection cites; LastRejectRuleIDs are those of the most
	// recent rejection, kept across resubmissions. Both are empty for rejections made before the policy.
	RejectRuleIDs     []string `json:"reject_rule_ids"`
	LastRejectRuleIDs []string `json:"last_reject_rule_ids"`
	// PolicyAcceptedVersion and PolicyAcceptedAt record the Recruiter's agreement to the Job Posting Policy at
	// the last submission; null for postings submitted before the policy existed.
	PolicyAcceptedVersion *string    `json:"policy_accepted_version"`
	PolicyAcceptedAt      *time.Time `json:"policy_accepted_at"`
	SubmissionCount       int32      `json:"submission_count"`
	IsResubmission        bool       `json:"is_resubmission"`
	Recruiter             Recruiter  `json:"recruiter"`
	Location              *string    `json:"location"`
	EmploymentType        *string    `json:"employment_type"`
	SalaryMin             *int32     `json:"salary_min"`
	SalaryMax             *int32     `json:"salary_max"`
	// SalaryCurrency is always USD.
	SalaryCurrency       string `json:"salary_currency"`
	InterviewSlot        *int32 `json:"interview_slot"`
	InterviewDuration    *int32 `json:"interview_duration"`
	InterviewWindowHours int32  `json:"interview_window_hours"`
	// EarlyStopRun is the Recruiter's early stop: null for the default (3), -1 for off.
	EarlyStopRun   *int32    `json:"early_stop_run"`
	RequiredAvatar *NamedRef `json:"required_avatar"`
	RequiredVoice  *NamedRef `json:"required_voice"`
	CreatedAt      time.Time `json:"created_at"`
	// ContentPath is job_descriptions.content_path: the storage key of the JD PDF for postings
	// created through POST /job-postings, or a full http(s) URL for older rows.
	ContentPath string `json:"content_path"`
	// DocumentURL is a short-lived link to the JD PDF (see DocumentExpiresAt); null when the posting
	// has no stored PDF.
	DocumentURL       *string    `json:"document_url"`
	DocumentExpiresAt *time.Time `json:"document_expires_at"`
	// RawText is the JD text: read from the PDF, or for postings created before PDF upload, the
	// plain-text object under ContentPath. It is null when ContentPath is a URL (the Admin opens the
	// file instead) or when the stored JD is missing.
	RawText *string `json:"raw_text"`
	// StoredText is job_descriptions.raw_text, present only for postings with a PDF.
	StoredText *string `json:"-"`
	// CoreQuestionCount tells the Admin whether the posting can be approved (it needs at least one).
	CoreQuestionCount int64 `json:"core_question_count"`
	// Questions holds the posting's interview questions so the Admin can inspect them before approving.
	Questions []ReviewQuestion `json:"questions"`
	// GradingIncompleteCount is how many questions lack an active rubric or a valid expected answer; the
	// posting cannot be approved while it is above zero (KAN-331). Counts only: the Admin does not see
	// expected answers here.
	GradingIncompleteCount int64 `json:"grading_incomplete_count"`
	// ReviewSubmitted is false while the Recruiter is still preparing a pending posting.
	ReviewSubmitted bool `json:"review_submitted"`
	// AIReview is the latest AI review of this submission; null when none was run.
	AIReview *AIReviewSummary `json:"ai_review"`
	// WeightsConfigured is false when the Recruiter set no evaluation weights, so the posting will
	// be scored with the default weights. It is informational and does not block approval.
	WeightsConfigured bool `json:"weights_configured"`
	// Coverage says whether the bank can cover every active metric within the session question limit
	// (KAN-377). The posting cannot be approved while it does not pass; the report names the missing
	// metrics. Always present on a posting read.
	Coverage *evaluationdomain.CoverageReport `json:"coverage"`
}

// ListFilter narrows the queue. A nil field means "no filter"; the date window is [From, To).
type ListFilter struct {
	Status      *PostingStatus
	RecruiterID *uuid.UUID
	From        *time.Time
	To          *time.Time
	Limit       int32
	Offset      int32
}
