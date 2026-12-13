package domain

import (
	"errors"

	"github.com/google/uuid"
)

// ErrInvalidReply marks a model reply that could not be read (not the JSON schema, an unknown citation). The
// pipeline turns it into the fixed line with reason invalid_output rather than provider_error.
var ErrInvalidReply = errors.New("the answer model's reply is not usable")

// Where a spoken reply came from (interview_reverse_exchanges.reply_source).
const (
	SourceGrounded = "grounded"
	SourceGeneral  = "general"
	SourceFixed    = "fixed"
)

// Why the fixed line was spoken (interview_reverse_exchanges.fixed_reason).
const (
	FixedRedirect      = "redirect"
	FixedLowRelevance  = "low_relevance"
	FixedNotAnswerable = "not_answerable"
	FixedInvalidOutput = "invalid_output"
	FixedProviderError = "provider_error"
	FixedBudget        = "budget"
)

// ModelInput is what the answer model reads. No passages means practice: a general answer about the role.
type ModelInput struct {
	Question  string
	RoleTitle string
	Passages  []Hit
}

// Answer is what the interviewer says to a reverse question, with where it came from. Citations are the passages
// a grounded reply used; the other sources have none.
type Answer struct {
	Text        string
	Source      string
	FixedReason string
	Citations   []uuid.UUID
}

// Fixed is the fixed line of the session type, with its reason.
func Fixed(practice bool, reason string) Answer {
	text := FixedRecruitment
	if practice {
		text = FixedPractice
	}
	return Answer{Text: text, Source: SourceFixed, FixedReason: reason}
}

// CandidateQuestion is one reverse question as the Recruiter reads it on the result: never scored. Documents names
// the documents a grounded reply cited (empty for the fixed line, or when they were deleted since).
type CandidateQuestion struct {
	Question    string   `json:"question"`
	Reply       string   `json:"reply"`
	Source      string   `json:"source"`
	FixedReason string   `json:"fixed_reason,omitempty"`
	Documents   []string `json:"documents"`
}
