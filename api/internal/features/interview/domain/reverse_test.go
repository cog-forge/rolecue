package domain

import (
	"strings"
	"testing"
	"time"
)

func reply(s string) *string { return &s }

func TestReverseEligible(t *testing.T) {
	for name, tc := range map[string]struct {
		cause        EndCause
		answered     int32
		typ          Type
		limit        int
		hasDocuments bool
		want         bool
	}{
		"practice completed":              {EndByCandidate, 4, TypePractice, 2, false, true},
		"recruitment with documents":      {EndByCandidate, 4, TypeRecruitment, 2, true, true},
		"recruitment without documents":   {EndByCandidate, 4, TypeRecruitment, 2, false, false},
		"phase switched off":              {EndByCandidate, 4, TypePractice, 0, false, false},
		"left before the last question":   {EndByCandidate, 3, TypePractice, 2, false, false},
		"timed out":                       {EndTimeLimit, 4, TypeRecruitment, 2, true, false},
		"abandoned":                       {EndBySystem, 4, TypePractice, 2, false, false},
		"stopped early":                   {EndEarlyStop, 3, TypePractice, 2, false, false},
		"early stop on the last question": {EndEarlyStop, 4, TypePractice, 2, false, false},
	} {
		if got := ReverseEligible(tc.cause, tc.answered, 4, tc.typ, tc.limit, tc.hasDocuments); got != tc.want {
			t.Errorf("%s: got %v", name, got)
		}
	}
}

func TestReverseState_Progress(t *testing.T) {
	now := time.Now()
	r := ReverseState{InvitedAt: &now, Limit: 2}
	if seq, open := r.NextSeq(); seq != 1 || !open || r.Pending() != nil || r.Done() {
		t.Fatalf("fresh: seq %d open %v", seq, open)
	}
	r.Exchanges = []ReverseExchange{{Seq: 1, Question: "Q1"}}
	if _, open := r.NextSeq(); open || r.Pending() == nil || r.Pending().Seq != 1 {
		t.Fatal("a question without a reply is pending and blocks the next one")
	}
	r.Exchanges[0].Reply = reply("A1")
	if seq, open := r.NextSeq(); seq != 2 || !open || r.Done() {
		t.Fatalf("after one exchange: seq %d open %v", seq, open)
	}
	r.Exchanges = append(r.Exchanges, ReverseExchange{Seq: 2, Question: "Q2", Reply: reply("A2")})
	if _, open := r.NextSeq(); open || !r.Done() {
		t.Fatal("two replied exchanges with limit 2 are done")
	}
	if _, open := (ReverseState{Limit: 2}).NextSeq(); open {
		t.Fatal("not invited: no question")
	}
}

func TestReverseTurnText(t *testing.T) {
	now := time.Now()
	r := ReverseState{InvitedAt: &now, Limit: 2}
	if text, final := ReverseTurnText(r); text != ReverseInvite || final {
		t.Fatalf("invite: %q %v", text, final)
	}
	r.Exchanges = []ReverseExchange{{Seq: 1, Question: "Q1", Reply: reply("The team ships weekly.")}}
	if text, final := ReverseTurnText(r); text != "The team ships weekly. Anything else?" || final {
		t.Fatalf("after one: %q %v", text, final)
	}
	r.Exchanges = append(r.Exchanges, ReverseExchange{Seq: 2, Question: "Q2", Reply: reply("Reviews happen on every change.")})
	if text, final := ReverseTurnText(r); text != "Reviews happen on every change." || !final {
		t.Fatalf("last: %q %v", text, final)
	}
}

func TestReverseInviteCopy(t *testing.T) {
	if ReverseInvite != "Before we finish, do you have any questions for me?" || ReverseContinue != "Anything else?" {
		t.Fatal("fixed lines changed")
	}
}

func TestReverseQuestionValid(t *testing.T) {
	if ReverseQuestionValid("  ") || ReverseQuestionValid(strings.Repeat("a", 501)) || !ReverseQuestionValid(" What does the team do? ") {
		t.Fatal("1 to 500 characters after trimming")
	}
}

func TestReversePosition(t *testing.T) {
	if ReversePosition(6, 1) != 7 || ReversePosition(6, 2) != 8 {
		t.Fatal("position is the stored answers plus the exchange number")
	}
}
