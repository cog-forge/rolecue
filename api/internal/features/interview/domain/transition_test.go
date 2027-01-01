package domain

import (
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestTopicChanged(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	sameA := a
	tests := []struct {
		name       string
		prev, next *uuid.UUID
		want       bool
	}{
		{"both known and equal", &a, &sameA, false},
		{"both known and different", &a, &b, true},
		{"previous unknown", nil, &b, true},
		{"next unknown", &a, nil, true},
		{"both unknown", nil, nil, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := TopicChanged(tc.prev, tc.next); got != tc.want {
				t.Fatalf("TopicChanged = %v, want %v", got, tc.want)
			}
		})
	}
}

// bannedClosingWords keep a line from judging the answers or promising an outcome. They are matched as whole
// words, so "Alright" is not "right".
var bannedClosingWords = []string{
	"correct", "incorrect", "wrong", "right", "great", "excellent", "good", "score", "report", "result",
	"results", "hired", "offer", "fail", "failed", "weak", "unfortunately", "feedback", "decision",
}

func wholeWords(line string) []string {
	return strings.FieldsFunc(strings.ToLower(line), func(r rune) bool { return r < 'a' || r > 'z' })
}

func checkLine(t *testing.T, label, line string, maxWords int) {
	t.Helper()
	if !strings.HasSuffix(line, ".") || strings.Contains(line, "?") {
		t.Errorf("%s: %q must end with a period and hold no question mark", label, line)
	}
	if words := strings.Fields(line); len(words) < 3 || len(words) > maxWords {
		t.Errorf("%s: %q has %d words, want 3 to %d", label, line, len(words), maxWords)
	}
	for _, r := range line {
		if r > 126 {
			t.Errorf("%s: %q holds a non-ASCII character", label, line)
			break
		}
	}
	for _, word := range wholeWords(line) {
		if slices.Contains(bannedClosingWords, word) {
			t.Errorf("%s: %q holds the banned word %q", label, line, word)
		}
	}
}

func TestTransitionPoolFollowsTheRules(t *testing.T) {
	pool := ReactionPool(ReactionTransition)
	if len(pool) != 11 {
		t.Fatalf("transition pool has %d lines, want 11", len(pool))
	}
	seen := map[string]bool{}
	for _, line := range pool {
		if seen[line] {
			t.Errorf("%q is listed twice", line)
		}
		seen[line] = true
		checkLine(t, "transition", line, 9)
	}
}

func TestTransitionIsNeverSilentAndNeverRepeats(t *testing.T) {
	pool := ReactionPool(ReactionTransition)
	for idx, last := range pool {
		calls := 0
		got := PickReaction(ReactionTransition, last, func(n int) int {
			calls++
			return idx
		})
		if got == "" || got == last || !slices.Contains(pool, got) {
			t.Fatalf("picked %q after %q", got, last)
		}
		if calls != 1 {
			t.Fatalf("a transition draws once (no silence draw), drew %d times", calls)
		}
	}
}

func TestClosingPoolsFollowTheRules(t *testing.T) {
	for _, reason := range []EndReason{EndCompleted, EndTimedOut, EndStoppedEarly} {
		pool := ClosingPool(reason)
		if len(pool) != 4 {
			t.Fatalf("%s closing pool has %d lines, want 4", reason, len(pool))
		}
		seen := map[string]bool{}
		for _, line := range pool {
			if seen[line] {
				t.Errorf("%s: %q is listed twice", reason, line)
			}
			seen[line] = true
			checkLine(t, string(reason), line, 16)
		}
	}
}

func TestLeftAndAbandonedHaveNoClosing(t *testing.T) {
	for _, reason := range []EndReason{EndLeft, EndAbandoned, EndReason("")} {
		if pool := ClosingPool(reason); pool != nil {
			t.Errorf("%q must have no closing, got %v", reason, pool)
		}
		if got := PickClosing(reason, func(int) int { return 0 }); got != "" {
			t.Errorf("%q picked %q", reason, got)
		}
	}
}

func TestClosingPoolIsACopyAndPickStaysInPool(t *testing.T) {
	pool := ClosingPool(EndCompleted)
	pool[0] = "changed"
	if ClosingPool(EndCompleted)[0] == "changed" {
		t.Fatal("ClosingPool must return a copy")
	}
	for idx := range ClosingPool(EndTimedOut) {
		got := PickClosing(EndTimedOut, func(n int) int { return idx })
		if !slices.Contains(ClosingPool(EndTimedOut), got) {
			t.Fatalf("picked %q outside the pool", got)
		}
	}
}

// A practice evaluation failed by the System never runs out of retries; a recruitment one keeps its cap.
func TestMaxEvaluationAttempts(t *testing.T) {
	if MaxEvaluationAttempts(TypePractice) <= 1000 || MaxEvaluationAttempts(TypeRecruitment) != EvaluationMaxAttempts {
		t.Fatalf("practice = %d, recruitment = %d", MaxEvaluationAttempts(TypePractice), MaxEvaluationAttempts(TypeRecruitment))
	}
}
