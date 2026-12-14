package domain

import (
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// ErrReverseQuestionInvalid is a reverse question that is empty or longer than MaxReverseQuestionChars.
var ErrReverseQuestionInvalid = apperror.New(apperror.CodeValidation, "Ask a question of 1 to 500 characters.")

// ReverseTurn is the interviewer turn of the phase as the live engine sends it. Position is where the next
// question would go; Index is that question's number, 1..Limit. Final is the last reply: the session completes
// once it is played.
type ReverseTurn struct {
	Position int32
	Index    int
	Limit    int
	Text     string
	Final    bool
}

// TurnReverse is an interviewer turn of the reverse-question phase at the end of a session (KAN-416): the invite,
// or a reply to the Candidate's question. It is never stored as a question and never scored.
const TurnReverse TurnKind = "reverse"

// Fixed lines of the phase (spec/SPEC-KAN-416-reverse-questions.md).
const (
	ReverseInvite   = "Before we finish, do you have any questions for me?"
	ReverseContinue = "Anything else?"
)

// MaxReverseQuestionChars bounds one reverse question.
const MaxReverseQuestionChars = 500

// ReverseExchange is one reverse question and, once chosen, its frozen reply.
type ReverseExchange struct {
	Seq         int
	Question    string
	Reply       *string
	Source      string
	FixedReason string
	Citations   []uuid.UUID
}

// ReverseState is a session's reverse-question phase. InvitedAt is nil when the phase never started. Limit is the
// number of questions the Candidate may ask.
type ReverseState struct {
	InvitedAt *time.Time
	Exchanges []ReverseExchange
	Limit     int
}

// ReverseEligible reports whether a session that just answered its last core question gets the phase: it would
// end as completed (not left, abandoned, timed out or stopped early), the phase is on, and a recruitment session
// has documents to answer from.
func ReverseEligible(cause EndCause, answeredCore, questionCount int32, typ Type, limit int, hasDocuments bool) bool {
	if cause != EndByCandidate || answeredCore < questionCount || limit <= 0 {
		return false
	}
	return typ != TypeRecruitment || hasDocuments
}

// NextSeq is the number of the next question and whether the Candidate may ask it now: the phase is open, every
// question asked so far has its reply, and the limit is not reached.
func (r ReverseState) NextSeq() (int, bool) {
	if r.InvitedAt == nil || r.Pending() != nil || len(r.Exchanges) >= r.Limit {
		return len(r.Exchanges) + 1, false
	}
	return len(r.Exchanges) + 1, true
}

// Pending is the asked question still waiting for its reply, nil when there is none.
func (r ReverseState) Pending() *ReverseExchange {
	if n := len(r.Exchanges); n > 0 && r.Exchanges[n-1].Reply == nil {
		return &r.Exchanges[n-1]
	}
	return nil
}

// Done reports whether every allowed question was asked and replied to.
func (r ReverseState) Done() bool {
	return r.InvitedAt != nil && len(r.Exchanges) >= r.Limit && r.Pending() == nil
}

// ReverseTurnText is what the interviewer says now in the phase: the invite before any question, else the last
// reply followed by "Anything else?" while questions remain. final is true when the reply is the last one: the
// session completes once it is played.
func ReverseTurnText(r ReverseState) (text string, final bool) {
	n := len(r.Exchanges)
	if n == 0 || r.Exchanges[n-1].Reply == nil {
		return ReverseInvite, false
	}
	last := strings.TrimSpace(*r.Exchanges[n-1].Reply)
	if n >= r.Limit {
		return last, true
	}
	return last + " " + ReverseContinue, false
}

// ReverseQuestionValid reports whether a reverse question has 1 to MaxReverseQuestionChars characters after
// trimming.
func ReverseQuestionValid(q string) bool {
	n := utf8.RuneCountInString(strings.TrimSpace(q))
	return n >= 1 && n <= MaxReverseQuestionChars
}

// ReversePosition is the conversation position of the turn that takes reverse question seq: after every stored
// answer. Reverse questions are never stored as answers, so answeredTurns does not move during the phase.
func ReversePosition(answeredTurns int32, seq int) int32 {
	return answeredTurns + int32(seq)
}
