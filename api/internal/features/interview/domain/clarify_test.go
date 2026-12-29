package domain

import (
	"errors"
	"strings"
	"testing"
)

func TestClarifyLeadRotatesPerModeAndFallback(t *testing.T) {
	rephrased := []string{
		"Sure, let me put it another way.", "Of course, here is another way to say it.", "No problem, let me say it differently.",
	}
	for n, line := range append(rephrased, rephrased[0]) {
		if got := ClarifyLead(Clarification{Mode: ClarifyRephrased}, n); got != line {
			t.Fatalf("rephrased lead %d = %q, want %q", n, got, line)
		}
	}
	approved := ClarifyLead(Clarification{Mode: ClarifyApproved}, 0)
	if approved == "" || approved == ClarifyLead(Clarification{Mode: ClarifyRephrased}, 0) {
		t.Fatalf("approved lead = %q", approved)
	}
	unavailable := ClarifyLead(Clarification{Mode: ClarifyOriginal, Reason: ClarifyModelUnavailable}, 0)
	none := ClarifyLead(Clarification{Mode: ClarifyOriginal, Reason: ClarifyNoText}, 0)
	if unavailable == none || !strings.Contains(unavailable, "another way") || !strings.Contains(none, "more to add") {
		t.Fatalf("original leads = %q / %q", unavailable, none)
	}
	for _, line := range []string{approved, unavailable, none} {
		if !strings.HasSuffix(line, ".") {
			t.Fatalf("lead %q must end a sentence, the words follow it", line)
		}
	}
}

func TestClarificationSaysItsWords(t *testing.T) {
	got := Clarification{Mode: ClarifyRephrased, Text: "What does a cache do for you?"}.Spoken("Question?", 0)
	if got != "Sure, let me put it another way. What does a cache do for you?" {
		t.Fatalf("spoken = %q", got)
	}
	// The original question is the words themselves, taken from the open question.
	orig := Clarification{Mode: ClarifyOriginal, Reason: ClarifyNoText}.Spoken("Explain caching.", 0)
	if orig != "I do not have more to add on this one, so here is the question again. Explain caching." {
		t.Fatalf("original = %q", orig)
	}
}

func TestValidateRephrase(t *testing.T) {
	const question = "Explain how you would design a rate limiter for a public API."
	guard := []string{"Use a token bucket stored in Redis with a Lua script", "missing atomic increments is a red flag"}
	cases := []struct {
		name, text string
		ok         bool
	}{
		{"a real rephrasing", "How would you build something that stops one caller from sending too many requests to a public API?", true},
		{"spaces are collapsed", "  How would  you stop a caller\n from flooding a public API?  ", true},
		{"empty", "   ", false},
		{"same as the question", "explain how you would design a RATE limiter for a public api", false},
		{"too long", strings.Repeat("word ", 61), false},
		{"copies the reference answer", "Think about a token bucket stored in Redis with it.", false},
		{"copies a red flag", "Avoid missing atomic increments is a red flag when you answer.", false},
		{"a short shared phrase is fine", "What would a token bucket do here?", true},
		{"a run that the question itself contains is fine", "How would you design a rate limiter for a public API, step by step?", true},
	}
	for _, tc := range cases {
		got, err := ValidateRephrase(question, tc.text, guard)
		if tc.ok && (err != nil || got == "" || strings.Contains(got, "\n") || strings.Contains(got, "  ")) {
			t.Fatalf("%s: got %q, %v", tc.name, got, err)
		}
		if !tc.ok && !errors.Is(err, ErrInvalidRephrase) {
			t.Fatalf("%s: err = %v", tc.name, err)
		}
	}
}

func TestClarifyAllowsAModelRephrasingUnderBothCaps(t *testing.T) {
	cases := []struct {
		name                    string
		onQuestion, inSession   int
		perQuestion, perSession int32
		want                    bool
	}{
		{"fresh", 0, 0, 2, 8, true},
		{"last one on the question", 1, 3, 2, 8, true},
		{"question cap", 2, 3, 2, 8, false},
		{"session cap", 0, 8, 2, 8, false},
		{"switched off per question", 0, 0, 0, 8, false},
		{"switched off per session", 0, 0, 2, 0, false},
	}
	for _, tc := range cases {
		if got := ClarifyRephraseAllowed(tc.onQuestion, tc.inSession, tc.perQuestion, tc.perSession); got != tc.want {
			t.Fatalf("%s: got %v", tc.name, got)
		}
	}
}

func TestClarifyLeadOffTopic(t *testing.T) {
	c := Clarification{Mode: ClarifyOriginal, Reason: ClarifyOffTopic}
	if got := ClarifyLead(c, 2); got != "Let me finish the question first." {
		t.Fatalf("ClarifyLead = %q", got)
	}
	if got := c.Spoken("How would you scale a queue?", 0); got != "Let me finish the question first. How would you scale a queue?" {
		t.Fatalf("Spoken = %q", got)
	}
}

func TestClarifyLeadNeverUsesAnotherWayWhenReplaying(t *testing.T) {
	capLead := ClarifyLead(Clarification{Mode: ClarifyRephrased, Reason: ClarifyCapReached, Text: "old"}, 1)
	if strings.Contains(capLead, "here is another way") {
		t.Fatalf("cap replay lead = %q, must not claim another way", capLead)
	}
	errLead := ClarifyLead(Clarification{Mode: ClarifyRephrased, Reason: ClarifyModelUnavailable, Text: "old"}, 1)
	if !strings.Contains(errLead, "could not") {
		t.Fatalf("model error replay lead = %q, want unavailable phrasing", errLead)
	}
	if got := ClarifyRemaining(1, 3, 2, 8); got != 1 {
		t.Fatalf("ClarifyRemaining = %d, want 1", got)
	}
	if got := ClarifyRemaining(2, 3, 2, 8); got != 0 {
		t.Fatalf("ClarifyRemaining at cap = %d, want 0", got)
	}
}
