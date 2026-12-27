package domain

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func TestNextDraft(t *testing.T) {
	asked := time.Date(2026, 12, 10, 8, 0, 0, 0, time.UTC)
	question := AskedQuestion{Position: 1, QuestionNumber: 1, Kind: TurnCore, Text: "Q1", AskedAt: asked}
	stored := func(take int32, change ...func(*AnswerDraft)) *AnswerDraft {
		draft := &AnswerDraft{Position: 1, Kind: TurnCore, Question: "Q1", AskedAt: asked, Transcript: "a", Audio: 2 * time.Second, Take: take}
		for _, c := range change {
			c(draft)
		}
		return draft
	}
	tests := []struct {
		name        string
		stored      *AnswerDraft
		take        Take
		wantErr     error
		wantTake    int32
		wantReplace int32
		wantAppend  int32
		wantText    string
		wantSpeech  time.Duration
	}{
		{name: "first recording", take: Take{Text: "a", Audio: 2 * time.Second}, wantTake: 1, wantText: "a", wantSpeech: 2 * time.Second},
		{name: "builds on a draft that is gone", take: Take{Text: "a", Base: 1}, wantErr: ErrDraftOutOfDate},
		{name: "record again", stored: stored(1), take: Take{Text: "b", Audio: 3 * time.Second, Base: 1}, wantTake: 2, wantReplace: 1, wantText: "b", wantSpeech: 3 * time.Second},
		{name: "add more", stored: stored(1), take: Take{Text: "b", Audio: 3 * time.Second, Append: true, Base: 1}, wantTake: 2, wantAppend: 1, wantText: "a b", wantSpeech: 5 * time.Second},
		{name: "older base", stored: stored(1), take: Take{Text: "b"}, wantErr: ErrDraftOutOfDate},
		{name: "a late take is still accepted", stored: stored(40), take: Take{Text: "b", Base: 40}, wantTake: 41, wantReplace: 1, wantText: "b"},
		{name: "draft of another position", stored: stored(1, func(d *AnswerDraft) { d.Position = 2 }), take: Take{Text: "new"}, wantTake: 1, wantText: "new"},
		{name: "draft of another kind", stored: stored(1, func(d *AnswerDraft) { d.Kind = TurnFollowUp }), take: Take{Text: "new"}, wantTake: 1, wantText: "new"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := NextDraft(tc.stored, question, tc.take)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("err = %v, want %v", err, tc.wantErr)
			}
			if tc.wantErr != nil {
				return
			}
			want := AnswerDraft{Position: 1, Kind: TurnCore, Question: "Q1", AskedAt: asked, Transcript: tc.wantText, Audio: tc.wantSpeech, Take: tc.wantTake, ReplaceCount: tc.wantReplace, AppendCount: tc.wantAppend}
			if got != want {
				t.Fatalf("draft = %+v, want %+v", got, want)
			}
		})
	}
}

func TestEditKeepsWhatWasHeard(t *testing.T) {
	heard := AnswerDraft{Position: 1, Kind: TurnCore, Question: "Q1", Transcript: "I use cough car", Take: 1}
	edited := heard.Edit("I use Kafka")
	if edited.Transcript != "I use Kafka" || edited.Heard == nil || *edited.Heard != "I use cough car" {
		t.Fatalf("edited = %+v", edited)
	}
	again := edited.Edit("I used Kafka")
	if again.Heard == nil || *again.Heard != "I use cough car" {
		t.Fatalf("a second edit lost what was heard: %+v", again)
	}
	if back := again.Edit("I use cough car"); back.Heard != nil {
		t.Fatalf("an undone edit counts as one: %+v", back)
	}
}

func TestAddMoreBuildsOnTheEditedText(t *testing.T) {
	question := AskedQuestion{Position: 1, Kind: TurnCore, Text: "Q1"}
	stored := &AnswerDraft{Position: 1, Kind: TurnCore, Question: "Q1", Transcript: "I use cough car", Take: 1}
	got, err := NextDraft(stored, question, Take{Text: "with Go", Append: true, Base: 1, BaseText: "I use Kafka"})
	if err != nil {
		t.Fatal(err)
	}
	if got.Transcript != "I use Kafka with Go" || got.Heard == nil || *got.Heard != "I use cough car with Go" {
		t.Fatalf("got = %+v", got)
	}
	// Recording again starts over: there is nothing left of the edit.
	got, err = NextDraft(&got, question, Take{Text: "new", Base: 2, BaseText: "ignored"})
	if err != nil || got.Transcript != "new" || got.Heard != nil {
		t.Fatalf("got = %+v, err = %v", got, err)
	}
}

func TestNextDraftRefusesATooLongAppendedAnswer(t *testing.T) {
	question := AskedQuestion{Position: 1, Kind: TurnCore, Text: "Q1"}
	stored := &AnswerDraft{Position: 1, Kind: TurnCore, Question: "Q1", Transcript: strings.Repeat("a", MaxAnswerLength-1), Take: 1}
	_, err := NextDraft(stored, question, Take{Text: "bb", Append: true, Base: 1})
	var appErr *apperror.AppError
	if !errors.As(err, &appErr) || appErr.Code != apperror.CodeValidation {
		t.Fatalf("err = %v, want a validation error", err)
	}
}

func TestReviewedNeedsTheSameQuestionAndRecording(t *testing.T) {
	stored := AnswerDraft{Position: 2, Kind: TurnFollowUp, Question: "Why?", Take: 1}
	if !stored.Reviewed(stored) {
		t.Fatal("the draft itself is refused")
	}
	for name, change := range map[string]func(*AnswerDraft){
		"position": func(d *AnswerDraft) { d.Position = 3 },
		"take":     func(d *AnswerDraft) { d.Take = 2 },
		"kind":     func(d *AnswerDraft) { d.Kind = TurnCore },
		"question": func(d *AnswerDraft) { d.Question = "How?" },
	} {
		seen := stored
		change(&seen)
		if stored.Reviewed(seen) {
			t.Errorf("a draft with another %s is accepted", name)
		}
	}
}
