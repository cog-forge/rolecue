package domain

import (
	"time"

	"github.com/google/uuid"
)

// CandidatePosting is the public content of the posting an Application was made to: the job description, the
// skills it asks for, the interview time limit and the window. Only the single-Application read carries it.
type CandidatePosting struct {
	InterviewDuration    *int32                 `json:"interview_duration"`
	QuestionCount        int32                  `json:"question_count"`
	InterviewWindowHours int32                  `json:"interview_window_hours"`
	RawText              string                 `json:"raw_text"`
	Requirements         []CandidateRequirement `json:"requirements"`
	// ContentPath is set when the job description is a stored text object; the service reads it into RawText.
	ContentPath string `json:"-"`
}

// CandidateRequirement is one requirement of a posting.
type CandidateRequirement struct {
	Name   string `json:"name"`
	Target string `json:"target"`
	Type   string `json:"type"`
}

// CandidateApplication is one of the Candidate's own Applications. It carries the status, the
// rejection reason and the interview deadline, and no transcript, audio, video or CV storage key.
type CandidateApplication struct {
	ID              uuid.UUID `json:"id"`
	JobPostingID    uuid.UUID `json:"job_posting_id"`
	JobPostingTitle string    `json:"job_posting_title"`
	// CompanyName and JobPostingLocation come from the posting and its Recruiter, for the list card.
	CompanyName        *string           `json:"company_name"`
	JobPostingLocation *string           `json:"job_posting_location"`
	Status             ApplicationStatus `json:"status"`
	RejectReason       *string           `json:"reject_reason"`
	// Posting is what the posting published; null on the list.
	Posting *CandidatePosting `json:"posting,omitempty"`
	// InterviewDeadline is set on CV approval: approval time + the posting's window.
	InterviewDeadline *time.Time `json:"interview_deadline"`
	// CanStartInterview is true only while the Application is interview_eligible and the deadline
	// has not passed. Start itself is checked again on the server when it exists.
	CanStartInterview  bool      `json:"can_start_interview"`
	Blocker            *string   `json:"blocker"`
	PostingUnavailable bool      `json:"-"`
	ReadAt             time.Time `json:"-"`
	// InterviewHasResult is true when an interview of this Application completed or holds a stored answer or
	// draft. Such an Application is not auto-rejected on expiry: it is closed and evaluated instead.
	InterviewHasResult bool `json:"-"`
	// Interview is the score and state of this Application's interview, or null (KAN-114).
	Interview *CandidateInterview `json:"interview"`
	// CV is a short-lived link to the file the Candidate sent. Only the single-Application read carries it,
	// and the storage key behind it is never returned.
	CV        *DetailCV `json:"cv,omitempty"`
	CVPath    *string   `json:"-"`
	CreatedAt time.Time `json:"created_at"`
	// UpdatedAt is the last time the Application changed: a decision, an approval or a rejection.
	UpdatedAt time.Time `json:"updated_at"`
}

// CanStartInterview reports whether the Candidate may start the recruitment interview now.
func CanStartInterview(status ApplicationStatus, deadline *time.Time, now time.Time) bool {
	return status == StatusInterviewEligible && deadline != nil && now.Before(*deadline)
}

// CandidateListFilter is one page of the Candidate's Applications. Page starts at 1.
type CandidateListFilter struct {
	Page     int32
	PageSize int32
	// Statuses narrows the list to these statuses as the Candidate sees them; empty lists all.
	Statuses []ApplicationStatus
	// Sort is one of the CandidateSort values; empty is CandidateSortRecent.
	Sort string
}

// Orders of the Candidate's Applications. Recent puts the interviews that can be taken now first, then the
// newest submissions.
const (
	CandidateSortRecent      = "recent"
	CandidateSortOldest      = "oldest"
	CandidateSortUpdatedDesc = "updated_desc"
	CandidateSortUpdatedAsc  = "updated_asc"
)

// CandidatePage is one page of the Candidate's Applications.
type CandidatePage struct {
	Items    []CandidateApplication `json:"items"`
	Total    int64                  `json:"total"`
	Page     int32                  `json:"page"`
	PageSize int32                  `json:"page_size"`
}
