// Package postingpolicy holds the Job Posting Policy: the numbered rules every Job Posting is reviewed
// against. The public page, the Admin's review screens and the AI review prompt all read these rules.
//
// posting-policy.json is the source. The frontend imports a copy of the same file
// (frontend/src/lib/posting-policy/posting-policy.json) and a test keeps the two identical. Change both, and
// raise the version whenever a rule's meaning changes: a Recruiter accepts one version of the policy.
//
// The rules are numbered without a gap. Removing or moving one renumbers the rules after it, so it needs a
// migration that renumbers the stored decisions and AI reviews with them (see 000140_renumber_posting_policy).
package postingpolicy

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
)

// Severity says what breaking a rule leads to.
type Severity string

const (
	// SeverityBlock: the posting is rejected, and repeating it can lead to the account being locked.
	SeverityBlock Severity = "block"
	// SeverityMustFix: the posting is rejected with guidance and can be fixed and resubmitted.
	SeverityMustFix Severity = "must_fix"
	// SeverityAdvice: a remark; the posting can still be approved.
	SeverityAdvice Severity = "advice"
)

// Text is one text in the two languages of the interface.
type Text struct {
	EN string `json:"en"`
	VI string `json:"vi"`
}

type Rule struct {
	ID       string   `json:"id"`
	Severity Severity `json:"severity"`
	Title    Text     `json:"title"`
	Body     Text     `json:"body"`
	// Exception says what the rule still allows; null when it has none.
	Exception *Text `json:"exception"`
}

type policy struct {
	Version       string `json:"version"`
	EffectiveDate string `json:"effective_date"`
	Rules         []Rule `json:"rules"`
}

//go:embed posting-policy.json
var source []byte

var current = mustLoad(source)

func mustLoad(raw []byte) policy {
	var p policy
	if err := json.Unmarshal(raw, &p); err != nil {
		panic(fmt.Errorf("posting policy: %w", err))
	}
	return p
}

// Version is the policy version a Recruiter accepts when submitting a posting.
func Version() string { return current.Version }

// Rules returns the rules in their published order.
func Rules() []Rule { return slices.Clone(current.Rules) }

// Find returns the rule with this ID.
func Find(id string) (Rule, bool) {
	for _, rule := range current.Rules {
		if rule.ID == id {
			return rule, true
		}
	}
	return Rule{}, false
}

// NormalizeIDs checks that every ID is a known rule and returns them without duplicates, in policy order. It
// reports false when the list holds an unknown ID.
func NormalizeIDs(ids []string) ([]string, bool) {
	for _, id := range ids {
		if _, ok := Find(id); !ok {
			return nil, false
		}
	}
	out := make([]string, 0, len(ids))
	for _, rule := range current.Rules {
		if slices.Contains(ids, rule.ID) {
			out = append(out, rule.ID)
		}
	}
	return out, true
}
