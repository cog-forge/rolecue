package domain

import (
	"time"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Decision is the Recruiter's final decision on an interviewed Application (KAN-115).
type Decision string

const (
	DecisionApprove Decision = "approve"
	DecisionReject  Decision = "reject"
)

// ExpiryRejectReason is stored on every Application the deadline rule rejects (KAN-214). Clients
// display it and never match on it.
const ExpiryRejectReason = "Interview deadline passed"

// ValidDecision reports whether value is one of the two final decisions.
func ValidDecision(value Decision) bool {
	return value == DecisionApprove || value == DecisionReject
}

// Status is the Application status a decision writes.
func (d Decision) Status() ApplicationStatus {
	if d == DecisionApprove {
		return StatusApproved
	}
	return StatusRejected
}

// InterviewSummary is the Recruiter's view of an Application's interview: the result and the
// recording state, never the transcript or the storage key.
type InterviewSummary struct {
	ID          uuid.UUID  `json:"id"`
	StartedAt   time.Time  `json:"started_at"`
	CompletedAt *time.Time `json:"completed_at"`
	// Status is in_progress until the session completes, then the evaluation status.
	Status string `json:"status" enums:"in_progress,pending,completed,failed"`
	// Score is the weighted overall with two decimals; null until evaluated and when withheld.
	Score *float64 `json:"score"`
	// ScoreOutcome is complete, partial or withheld for a rubric-graded interview; null before it is evaluated
	// and for interviews evaluated before rubric grading.
	ScoreOutcome *string `json:"score_outcome" enums:"complete,partial,withheld"`
	RecordStatus string  `json:"record_status" enums:"none,uploading,processing,ready,failed,deleted"`
	// EndReason is how the interview ended: completed, left early by the Candidate, abandoned, or timed_out
	// when the posting's interview time limit ran out (the answers given are evaluated). Null
	// while it runs and for interviews ended before the reason was recorded.
	EndReason *string `json:"end_reason" enums:"completed,left,abandoned,timed_out,stopped_early"`
}

// CandidateInterview is the Candidate's view of the interview of one of their Applications:
// the state only. A recruitment score is never shown to the Candidate.
type CandidateInterview struct {
	ID          uuid.UUID  `json:"id"`
	CompletedAt *time.Time `json:"completed_at"`
	Status      string     `json:"status" enums:"in_progress,pending,completed,failed"`
	// EndReason is how the interview ended (completed, left, abandoned or timed_out); null while it runs.
	EndReason *string `json:"end_reason" enums:"completed,left,abandoned,timed_out,stopped_early"`
}

// FinalReview says when the Recruiter may decide and whether they can decide now. OpensAt is the
// latest interview deadline of the posting: the Recruiter waits for every Candidate's window to close,
// unless the intake is closed and every interview is done, which opens the decision at once (CanDecide
// is then true while OpensAt is still in the future).
type FinalReview struct {
	OpensAt   *time.Time `json:"opens_at"`
	CanDecide bool       `json:"can_decide"`
}

// InterviewStatus derives the interview status the same way for both views: in_progress while the
// session is not completed, then its evaluation status.
func InterviewStatus(completedAt *time.Time, evaluationStatus string) string {
	if completedAt == nil {
		return "in_progress"
	}
	return evaluationStatus
}

// InterviewsSettled reports that no further interview can start on the posting: its intake is closed,
// so no CV can be approved and given a new 24-hour window, and no Application is still
// interview_eligible (awaiting is that count, an unfinished session included). The Recruiter then has
// nothing left to wait for, so the final decision opens before the latest deadline.
func InterviewsSettled(postingStatus string, awaiting int64) bool {
	return (postingStatus == "intake_closed" || postingStatus == "closed") && awaiting == 0
}

// CanDecide reports whether the final decision is open: the Application is interviewed and either every
// interview of the posting is settled (InterviewsSettled) or the review window (the latest deadline)
// has opened.
func CanDecide(status ApplicationStatus, opensAt *time.Time, settled bool, now time.Time) bool {
	if status != StatusInterviewed {
		return false
	}
	return settled || (opensAt != nil && !now.Before(*opensAt))
}

// ExpiredForRejection is the auto-reject rule (KAN-214): an interview_eligible Application whose
// deadline is strictly before now and whose interview has no result. A result is a completed session, or
// one with a stored answer or draft, which the System Handler closes and evaluates. A session that was
// started with nothing answered counts as expired. The SQL in expiry.sql applies the same predicate.
func ExpiredForRejection(status ApplicationStatus, deadline *time.Time, hasResult bool, now time.Time) bool {
	return status == StatusInterviewEligible && deadline != nil && deadline.Before(now) && !hasResult
}

var (
	// ErrInterviewInProgress: withdrawing would leave a room that keeps recording for a withdrawn application.
	ErrInterviewInProgress        = apperror.New(apperror.CodeInterviewInProgress, "your interview for this application is still open; finish or leave it before withdrawing")
	ErrApplicationNotWithdrawable = apperror.New(apperror.CodeApplicationNotEligible,
		"the application is already decided and cannot be withdrawn")
	ErrApplicationNotInterviewed = apperror.New(apperror.CodeApplicationNotInterviewed,
		"application has no completed interview to decide on")
	ErrFinalReviewLocked = apperror.New(apperror.CodeFinalReviewLocked,
		"the final decision opens after every interview deadline of this job posting")
)
