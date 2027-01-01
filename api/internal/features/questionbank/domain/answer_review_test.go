package domain

import "testing"

func TestAnswerNeedsReview(t *testing.T) {
	old, fresh, blank := "B-tree lookup", "Hash join cost", " "
	for name, c := range map[string]struct {
		was, reworded, other, sent, want bool
		before, after                    *string
	}{
		"reworded, answer untouched":     {reworded: true, before: &old, after: &old, want: true},
		"reworded, same answer resent":   {reworded: true, sent: true, before: &old, after: &old, want: true},
		"reworded with a new answer":     {reworded: true, sent: true, before: &old, after: &fresh},
		"difficulty saved while waiting": {was: true, other: true, sent: true, before: &old, after: &old, want: true},
		"confirmed without rewording":    {was: true, sent: true, before: &old, after: &old},
		"another field saved":            {was: true, before: &old, after: &old, want: true},
		"no answer to review":            {reworded: true, before: nil, after: nil},
		"answer cleared":                 {was: true, sent: true, before: &old, after: &blank},
		"difficulty change, not flagged": {before: &old, after: &old},
	} {
		if got := AnswerNeedsReview(c.was, c.reworded, c.other, c.sent, c.before, c.after); got != c.want {
			t.Errorf("%s: got %v, want %v", name, got, c.want)
		}
	}
}
