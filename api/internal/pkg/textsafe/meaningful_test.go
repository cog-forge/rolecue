package textsafe

import "testing"

func TestMeaningful(t *testing.T) {
	for value, want := range map[string]bool{
		"Lê": true, "Java": true, ".": false, "1": false, "!@#$%^&*": false, "a": false, "   b  ": false, "12345": false,
	} {
		if got := Meaningful(value, 2); got != want {
			t.Errorf("Meaningful(%q) = %v, want %v", value, got, want)
		}
	}
}
