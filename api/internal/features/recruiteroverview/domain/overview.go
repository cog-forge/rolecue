// Package domain holds the Recruiter overview: read-only aggregates over one Recruiter's own Job Postings,
// Applications and recruitment interviews. It carries no candidate names, CV content or answers.
//
// Definitions shared by every type below:
//   - window is [now-days, now): from is inclusive, to (now) is exclusive; previous_window is the
//     immediately preceding window of equal length, so every windowed figure has a same-length comparison.
//   - everything is scoped to the Job Postings the caller owns.
//   - applications by status are all-time counts; received_* count applications created in a window.
//   - interviews are recruitment interviews; completed_* use completed_at and the average score covers only
//     the interviews that have a score.
package domain

import (
	"time"

	"github.com/google/uuid"
)

// DefaultWindowDays is the window used when the request names no days.
const DefaultWindowDays = 30

// WindowDays lists the windows a Recruiter can ask for.
var WindowDays = []int{7, 30, 90}

// MaxRangeDays is the longest from-to range a Recruiter can ask for.
const MaxRangeDays = 365

// TopPostingLimit is how many Job Postings the overview ranks.
const TopPostingLimit = 5

// RecruiterOverview is the whole Recruiter overview response.
type RecruiterOverview struct {
	GeneratedAt    time.Time                     `json:"generated_at"`
	Window         RecruiterOverviewWindow       `json:"window"`
	PreviousWindow RecruiterOverviewWindow       `json:"previous_window"`
	Applications   RecruiterOverviewApplications `json:"applications"`
	Interviews     RecruiterOverviewInterviews   `json:"interviews"`
	Postings       RecruiterOverviewPostings     `json:"postings"`
	Activity       RecruiterOverviewActivity     `json:"activity"`
	TopPostings    []RecruiterTopPosting         `json:"top_postings"`
}

// RecruiterOverviewWindow is the time window the windowed counts cover: [from, to).
type RecruiterOverviewWindow struct {
	Days int       `json:"days"`
	From time.Time `json:"from"`
	To   time.Time `json:"to"`
}

// RecruiterOverviewApplications is the pipeline (all-time, by status) and what arrived in each window.
type RecruiterOverviewApplications struct {
	Pending                  int64 `json:"pending"`
	InterviewEligible        int64 `json:"interview_eligible"`
	Interviewed              int64 `json:"interviewed"`
	Approved                 int64 `json:"approved"`
	Rejected                 int64 `json:"rejected"`
	ReceivedInWindow         int64 `json:"received_in_window"`
	ReceivedInPreviousWindow int64 `json:"received_in_previous_window"`
}

// RecruiterOverviewInterviews counts completed recruitment interviews in each window. A score is null when no
// completed interview in that window has one.
type RecruiterOverviewInterviews struct {
	CompletedInWindow         int64    `json:"completed_in_window"`
	CompletedInPreviousWindow int64    `json:"completed_in_previous_window"`
	AverageScore              *float64 `json:"average_score"`
	PreviousAverageScore      *float64 `json:"previous_average_score"`
}

// RecruiterOverviewPostings counts the caller's Job Postings.
type RecruiterOverviewPostings struct {
	Total        int64 `json:"total"`
	Open         int64 `json:"open"`
	IntakeClosed int64 `json:"intake_closed"`
}

// RecruiterOverviewActivity pairs buckets at the same offset within each window. The first bucket starts at the
// window boundary. The final bucket ends at the window boundary even if it is shorter than BucketDays.
type RecruiterOverviewActivity struct {
	BucketDays int                       `json:"bucket_days"`
	Buckets    []RecruiterActivityBucket `json:"buckets"`
}

// RecruiterActivityBucket holds, for one bucket of the window and of the previous window, the applications received
// and the interviews completed.
type RecruiterActivityBucket struct {
	Applications         int64 `json:"applications"`
	Interviews           int64 `json:"interviews"`
	PreviousApplications int64 `json:"previous_applications"`
	PreviousInterviews   int64 `json:"previous_interviews"`
}

// RecruiterTopPosting is one Job Posting ranked by the applications it received in the window.
type RecruiterTopPosting struct {
	ID                   uuid.UUID `json:"id"`
	Title                string    `json:"title"`
	Applications         int64     `json:"applications"`
	PreviousApplications int64     `json:"previous_applications"`
}
