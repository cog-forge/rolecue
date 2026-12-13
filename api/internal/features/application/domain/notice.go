package domain

import (
	"time"

	"github.com/google/uuid"
)

// ApplicationScope identifies the posting and owning recruiter for an application,
// used by cache invalidation after cross-cutting transitions (expiry, interview completion).
type ApplicationScope struct {
	ApplicationID uuid.UUID
	PostingID     uuid.UUID
	RecruiterID   uuid.UUID
}

// NoticeContext is what an Application email needs: who receives it and which posting it is about.
// It carries no CV, transcript, recording, evaluation or storage data (KAN-219).
type NoticeContext struct {
	ApplicationID     uuid.UUID
	JobPostingID      uuid.UUID
	PostingTitle      string
	CandidateName     string
	CandidateEmail    string
	RecruiterEmail    string
	InterviewDeadline *time.Time
	// Status is the Application's status when the context was read. The interviewed notice checks it, since
	// ending a session moves only an Application that still waited for its interview.
	Status ApplicationStatus
}

// PostingNoticeContext is what a posting email needs: the posting and the Recruiter who owns it.
type PostingNoticeContext struct {
	PostingID      uuid.UUID
	Title          string
	RecruiterEmail string
}
