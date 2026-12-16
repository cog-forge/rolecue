package domain

import (
	"strings"
	"testing"
)

func TestNormalizeGradeBands(t *testing.T) {
	// A Recruiter may split the scale however they like: here two ranges, then six.
	got, err := NormalizeGradeBands([]GradeBand{{UpTo: 83, Label: " Bad ", Color: "#DC2626"}, {UpTo: 100, Color: "#16a34a"}})
	if err != nil {
		t.Fatal(err)
	}
	if got[0].Label != "Bad" || got[0].Color != "#dc2626" {
		t.Fatalf("not normalised: %+v", got[0])
	}
	many := []GradeBand{{0, "", "#000000"}, {20, "", "#111111"}, {40, "", "#222222"}, {60, "", "#333333"}, {80, "", "#444444"}, {100, "", "#555555"}}
	if _, err := NormalizeGradeBands(many); err != nil {
		t.Fatal(err)
	}
	if _, err := NormalizeGradeBands(DefaultGradeBands()); err != nil {
		t.Fatalf("the defaults must be valid: %v", err)
	}
	for name, bad := range map[string][]GradeBand{
		"none":          {},
		"not rising":    {{70, "", "#000000"}, {70, "", "#111111"}, {100, "", "#222222"}},
		"gap at top":    {{50, "", "#000000"}, {99, "", "#111111"}},
		"over 100":      {{101, "", "#000000"}},
		"bad colour":    {{100, "", "red"}},
		"long label":    {{100, strings.Repeat("a", 31), "#000000"}},
		"too many":      make([]GradeBand, MaxGradeBands+1),
		"negative edge": {{-1, "", "#000000"}, {100, "", "#111111"}},
	} {
		if _, err := NormalizeGradeBands(bad); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}
