package domain

import (
	"errors"
	"fmt"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// MaxAnswerLength bounds one answer, as text, in characters.
const MaxAnswerLength = 8000

// ErrDraftOutOfDate refuses a recording or a confirmation that builds on another draft than the stored one.
var ErrDraftOutOfDate = errors.New("the answer draft changed")

// AnswerDraft is a transcribed spoken answer the Candidate has not confirmed yet (KAN-389). It is not an
// answer: nothing scores it and it never counts towards progress.
type AnswerDraft struct {
	Position      int32
	Kind          TurnKind
	Question      string
	AskedAt       time.Time
	Transcript    string
	LowConfidence bool
	// Audio is the length of the speech the draft was transcribed from, 0 when unknown.
	Audio time.Duration
	// Take numbers the recordings of this draft: 1 for the first one.
	Take int32
}

// For reports whether the draft belongs to this open question.
func (d AnswerDraft) For(question AskedQuestion) bool {
	return d.Position == question.Position && d.Kind == question.Kind && d.Question == question.Text
}

// Reviewed reports whether d is the draft the Candidate looked at. Position and Take alone do not say: a
// follow-up and a core question can hold the same position, each with its own first recording.
func (d AnswerDraft) Reviewed(seen AnswerDraft) bool {
	return d.Position == seen.Position && d.Take == seen.Take && d.Kind == seen.Kind && d.Question == seen.Question
}

// Take is one transcribed recording. Append adds it to the draft instead of replacing it, and Base is the
// draft's Take it builds on, 0 without a draft: it makes a resent recording harmless.
type Take struct {
	Text          string
	Audio         time.Duration
	LowConfidence bool
	Append        bool
	Base          int32
}

// NextDraft applies one recording to the stored draft of the open question. A stored draft of another
// question counts as none. A draft takes any number of recordings.
func NextDraft(stored *AnswerDraft, question AskedQuestion, take Take) (AnswerDraft, error) {
	if stored != nil && !stored.For(question) {
		stored = nil
	}
	next := AnswerDraft{
		Position: question.Position, Kind: question.Kind, Question: question.Text, AskedAt: question.AskedAt,
		Transcript: take.Text, Audio: take.Audio, LowConfidence: take.LowConfidence, Take: 1,
	}
	var base int32
	if stored != nil {
		base = stored.Take
	}
	if take.Base != base {
		return AnswerDraft{}, ErrDraftOutOfDate
	}
	if stored == nil {
		return next, nil
	}
	next.Take = stored.Take + 1
	if take.Append {
		next.Transcript = stored.Transcript + " " + take.Text
		next.Audio = stored.Audio + take.Audio
		next.LowConfidence = stored.LowConfidence || take.LowConfidence
	}
	if utf8.RuneCountInString(next.Transcript) > MaxAnswerLength {
		return AnswerDraft{}, apperror.New(apperror.CodeValidation, fmt.Sprintf("answer must be at most %d characters", MaxAnswerLength))
	}
	return next, nil
}
