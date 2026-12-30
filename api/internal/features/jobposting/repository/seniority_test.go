package repository

import "testing"

// The level is stored in lower case and resolved case-insensitively, so a patch that sends the same level in
// another case (or with stray spaces) is not a change.
func TestSameSeniorityIgnoresCaseAndPadding(t *testing.T) {
	for _, tc := range []struct {
		name         string
		stored, sent string
		want         bool
	}{
		{"same", "senior", "senior", true},
		{"capitalised", "senior", "Senior", true},
		{"upper case", "staff", "STAFF", true},
		{"padded", "senior", "  Senior ", true},
		{"different level", "senior", "Junior", false},
		{"empty sent", "senior", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := sameSeniority(tc.stored, tc.sent); got != tc.want {
				t.Fatalf("sameSeniority(%q, %q) = %v, want %v", tc.stored, tc.sent, got, tc.want)
			}
		})
	}
}
