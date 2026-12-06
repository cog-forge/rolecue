package domain

import (
	"slices"
	"strings"
	"testing"
)

var reactionStates = []ReactionState{ReactionClear, ReactionProbe, ReactionNeutral}

var bannedReactionWords = []string{
	"great", "perfect", "correct", "excellent", "exactly", "nice", "awesome", "wrong", "incorrect",
}

func TestReactionPoolsFollowTheRules(t *testing.T) {
	wantSize := map[ReactionState]int{ReactionClear: 12, ReactionProbe: 10, ReactionNeutral: 8}
	for _, state := range reactionStates {
		pool := ReactionPool(state)
		if len(pool) != wantSize[state] {
			t.Fatalf("%s pool has %d lines, want %d", state, len(pool), wantSize[state])
		}
		seen := map[string]bool{}
		for _, line := range pool {
			if seen[line] {
				t.Errorf("%s: %q is listed twice", state, line)
			}
			seen[line] = true
			if !strings.HasSuffix(line, ".") || strings.Contains(line, "?") {
				t.Errorf("%s: %q must end with a period and hold no question mark", state, line)
			}
			if words := strings.Fields(line); len(words) < 3 || len(words) > 8 {
				t.Errorf("%s: %q has %d words, want 3 to 8", state, line, len(words))
			}
			for _, r := range line {
				if r > 126 {
					t.Errorf("%s: %q holds a non-ASCII character", state, line)
					break
				}
			}
			for _, word := range strings.FieldsFunc(strings.ToLower(line), func(r rune) bool {
				return !(r >= 'a' && r <= 'z')
			}) {
				if slices.Contains(bannedReactionWords, word) {
					t.Errorf("%s: %q holds the banned word %q", state, line, word)
				}
			}
		}
	}
}

func TestReactionPoolIsACopy(t *testing.T) {
	pool := ReactionPool(ReactionClear)
	pool[0] = "changed"
	if ReactionPool(ReactionClear)[0] == "changed" {
		t.Fatal("ReactionPool must return a copy")
	}
}

func TestPickReactionNeverRepeatsTheLastLine(t *testing.T) {
	for _, state := range []ReactionState{ReactionProbe, ReactionNeutral, ReactionClear} {
		pool := ReactionPool(state)
		for idx, last := range pool {
			calls := 0
			got := PickReaction(state, last, func(n int) int {
				calls++
				if n == 4 && state == ReactionClear && calls == 1 {
					return 1 // speak
				}
				return idx
			})
			if got == "" || got == last {
				t.Fatalf("%s: picked %q after %q", state, got, last)
			}
			if !slices.Contains(pool, got) {
				t.Fatalf("%s: %q is not in the pool", state, got)
			}
		}
	}
}

func TestPickReactionClearIsSometimesSilent(t *testing.T) {
	var asked []int
	got := PickReaction(ReactionClear, "", func(n int) int {
		asked = append(asked, n)
		return 0
	})
	if got != "" {
		t.Fatalf("a zero draw must stay silent, got %q", got)
	}
	if len(asked) != 1 || asked[0] != 4 {
		t.Fatalf("the silence draw is intn(4) and comes first, got %v", asked)
	}
	for _, draw := range []int{1, 2, 3} {
		spoke := PickReaction(ReactionClear, "", func(n int) int {
			if n == 4 {
				return draw
			}
			return 0
		})
		if spoke != ReactionPool(ReactionClear)[0] {
			t.Fatalf("draw %d must speak the first pool line, got %q", draw, spoke)
		}
	}
}

func TestPickReactionProbeAndNeutralAreNeverSilent(t *testing.T) {
	for _, state := range []ReactionState{ReactionProbe, ReactionNeutral} {
		pool := ReactionPool(state)
		for idx := range pool {
			if got := PickReaction(state, "", func(int) int { return idx }); got != pool[idx] {
				t.Fatalf("%s: draw %d gave %q, want %q", state, idx, got, pool[idx])
			}
		}
	}
}

func TestPickReactionUnknownStateIsSilent(t *testing.T) {
	if got := PickReaction("", "", func(int) int { return 0 }); got != "" {
		t.Fatalf("unknown state spoke %q", got)
	}
	if got := PickReaction("angry", "", func(int) int { return 0 }); got != "" {
		t.Fatalf("unknown state spoke %q", got)
	}
}
