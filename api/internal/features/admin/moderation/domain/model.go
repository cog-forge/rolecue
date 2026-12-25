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

type AIReviewDimension struct {
	Status  string `json:"status"`
	Summary string `json:"summary"`
}

type AIReviewSummary struct {
	Recommendation string            `json:"recommendation"`
	Summary        string            `json:"summary"`
	Consistency    AIReviewDimension `json:"consistency"`
	Correctness    AIReviewDimension `json:"correctness"`
	LevelAlignment AIReviewDimension `json:"level_alignment"`
	Strengths      []string          `json:"strengths"`
	Concerns       []string          `json:"concerns"`
}

type ReviewPosting struct {
	CompanyName       *string                          `json:"company_name"`
	CompanyWebsite    *string                          `json:"company_website"`
	SeniorityLevel    string                           `json:"seniority_level"`
	RefinementNote    string                           `json:"refinement_note"`
	Requirements      []Requirement                    `json:"requirements"`
	Evaluation        *evaluationdomain.PostingWeights `json:"evaluation"`
	ID                uuid.UUID                        `json:"id"`
	Title             string                           `json:"title"`
	Status            PostingStatus                    `json:"status"`
	RejectReason      *string                          `json:"reject_reason"`
	LastRejectReason  *string                          `json:"last_reject_reason"`
	SubmissionCount   int32                            `json:"submission_count"`
	IsResubmission    bool                             `json:"is_resubmission"`
	Recruiter         Recruiter                        `json:"recruiter"`
	Location          *string                          `json:"location"`
	EmploymentType    *string                          `json:"employment_type"`
	SalaryMin         *int32                           `json:"salary_min"`
	SalaryMax         *int32                           `json:"salary_max"`
	InterviewSlot     *int32                           `json:"interview_slot"`
	InterviewDuration *int32                           `json:"interview_duration"`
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
