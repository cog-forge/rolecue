package postingpolicy

import (
	"bytes"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestPolicyIsComplete(t *testing.T) {
	if strings.TrimSpace(Version()) == "" {
		t.Fatal("the policy has no version")
	}
	if _, err := time.Parse(time.DateOnly, current.EffectiveDate); err != nil {
		t.Fatalf("effective_date: %v", err)
	}
	rules := Rules()
	if len(rules) != 14 {
		t.Fatalf("got %d rules, want 14", len(rules))
	}
	for i, rule := range rules {
		if want := fmt.Sprintf("JP-%02d", i+1); rule.ID != want {
			t.Errorf("rule %d is %s, want %s", i, rule.ID, want)
		}
		switch rule.Severity {
		case SeverityBlock, SeverityMustFix, SeverityAdvice:
		default:
			t.Errorf("%s has severity %q", rule.ID, rule.Severity)
		}
		texts := []Text{rule.Title, rule.Body}
		if rule.Exception != nil {
			texts = append(texts, *rule.Exception)
		}
		for _, text := range texts {
			if strings.TrimSpace(text.EN) == "" || strings.TrimSpace(text.VI) == "" {
				t.Errorf("%s misses a text in one language", rule.ID)
			}
		}
	}
}

// The frontend cannot import a file outside its own folder, so it keeps a copy.
func TestFrontendCopyIsIdentical(t *testing.T) {
	frontend, err := os.ReadFile("../../../../frontend/src/lib/posting-policy/posting-policy.json")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(source, frontend) {
		t.Fatal("frontend/src/lib/posting-policy/posting-policy.json differs from the API's posting-policy.json; copy the file over")
	}
}

func TestNormalizeIDs(t *testing.T) {
	got, ok := NormalizeIDs([]string{"JP-09", "JP-02", "JP-09"})
	if !ok || !slices.Equal(got, []string{"JP-02", "JP-09"}) {
		t.Fatalf("got %v %v", got, ok)
	}
	if _, ok := NormalizeIDs([]string{"JP-02", "JP-99"}); ok {
		t.Fatal("an unknown rule was accepted")
	}
	if _, ok := NormalizeIDs([]string{"JP-02", "JP-10 (v1.0)"}); ok {
		t.Fatal("a rule of version 1.0 was accepted")
	}
	if got, ok := NormalizeIDs(nil); !ok || len(got) != 0 {
		t.Fatalf("got %v %v for no IDs", got, ok)
	}
}

func TestRulesReturnsACopy(t *testing.T) {
	Rules()[0].ID = "changed"
	if _, ok := Find("JP-01"); !ok {
		t.Fatal("a caller changed the policy")
	}
}
