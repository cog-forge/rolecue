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
	Position   int32
	Kind       TurnKind
	Question   string
	AskedAt    time.Time
	Transcript string
	// Heard is what speech-to-text heard, nil while the Transcript is exactly that.
	Heard         *string
	LowConfidence bool
	// Audio is the length of the speech the draft was transcribed from, 0 when unknown.
	Audio time.Duration
	// Take numbers the recordings of this draft: 1 for the first one.
	Take int32
	// Telemetry fields preserved on the draft until ConfirmDraft copies them to turn_telemetry.
	ReplaceCount     int32
	AppendCount      int32
	ClientThinkingMs *int32
	WasHeld          bool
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

// Edit returns the draft with the text the Candidate made of it. What was heard stays next to it, also over
// several edits, and an edit that ends where it began is none.
func (d AnswerDraft) Edit(text string) AnswerDraft {
	heard := d.Transcript
	if d.Heard != nil {
		heard = *d.Heard
	}
	d.Transcript, d.Heard = text, &heard
	if text == heard {
		d.Heard = nil
	}
	return d
}

// Take is one transcribed recording. Append adds it to the draft instead of replacing it, and Base is the
// draft's Take it builds on, 0 without a draft: it makes a resent recording harmless.
type Take struct {
	Text          string
	Audio         time.Duration
	LowConfidence bool
	Append        bool
	Base          int32
	// BaseText is the text of the draft as the Candidate edited it, which an appended recording builds on. Empty
	// means that they changed nothing.
	BaseText         string
	ClientThinkingMs *int32
	WasHeld          bool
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
		ClientThinkingMs: take.ClientThinkingMs, WasHeld: take.WasHeld,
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
	next.WasHeld = stored.WasHeld || take.WasHeld
	if stored.ClientThinkingMs != nil {
		next.ClientThinkingMs = stored.ClientThinkingMs
	}
	if take.Append {
		base := *stored
		if take.BaseText != "" {
			base = stored.Edit(take.BaseText)
		}
		next.Transcript = base.Transcript + " " + take.Text
		if base.Heard != nil {
			heard := *base.Heard + " " + take.Text
			next.Heard = &heard
		}
		next.Audio = stored.Audio + take.Audio
		next.LowConfidence = stored.LowConfidence || take.LowConfidence
		next.ReplaceCount = stored.ReplaceCount
		next.AppendCount = stored.AppendCount + 1
	} else {
		next.ReplaceCount = stored.ReplaceCount + 1
		next.AppendCount = stored.AppendCount
	}
	if utf8.RuneCountInString(next.Transcript) > MaxAnswerLength {
		return AnswerDraft{}, apperror.New(apperror.CodeValidation, fmt.Sprintf("answer must be at most %d characters", MaxAnswerLength))
	}
	return next, nil
}
