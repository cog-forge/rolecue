package domain

import "testing"

func TestRepeatLeadRotates(t *testing.T) {
	want := []string{"Of course, let me repeat that.", "Sure, here is the question again.", "No problem, I will say it once more."}
	for n, line := range append(want, want[0]) {
		if got := RepeatLead(n); got != line {
			t.Fatalf("RepeatLead(%d) = %q, want %q", n, got, line)
		}
	}
}
