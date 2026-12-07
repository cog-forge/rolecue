package service

import (
	"encoding/json"
	"os"
	"testing"
)

// The form (zod) and this service must refuse the same input. The cases live in one file that the Vitest
// schema tests read too.
const sharedRulesFile = "../../../../../frontend/tests/fixtures/requirement-input-rules.json"

type sharedRules struct {
	Names []struct {
		Name   string  `json:"name"`
		Reason *string `json:"reason"`
	} `json:"names"`
	Notes []struct {
		Note   string  `json:"note"`
		Reason *string `json:"reason"`
	} `json:"notes"`
}

func loadSharedRules(t *testing.T) sharedRules {
	t.Helper()
	raw, err := os.ReadFile(sharedRulesFile)
	if err != nil {
		t.Fatal(err)
	}
	var rules sharedRules
	if err := json.Unmarshal(raw, &rules); err != nil {
		t.Fatal(err)
	}
	if len(rules.Names) == 0 || len(rules.Notes) == 0 {
		t.Fatal("the shared rule cases are empty")
	}
	return rules
}

func TestSharedRequirementNameCases(t *testing.T) {
	for _, tc := range loadSharedRules(t).Names {
		t.Run(tc.Name, func(t *testing.T) {
			_, err := checkRequirements(requirementRows("Kubernetes", tc.Name))
			if tc.Reason == nil {
				if err != nil {
					t.Fatalf("rejected %q: %v", tc.Name, err)
				}
				return
			}
			issue := inputIssue(t, err)
			if issue.Field != "requirements" || issue.Index == nil || *issue.Index != 1 || issue.Reason != *tc.Reason {
				t.Fatalf("issue = %+v, want requirement 1 with reason %s", issue, *tc.Reason)
			}
		})
	}
}

func TestSharedRefinementNoteCases(t *testing.T) {
	for _, tc := range loadSharedRules(t).Notes {
		t.Run(tc.Note, func(t *testing.T) {
			_, err := refinementNote(tc.Note)
			if tc.Reason == nil {
				if err != nil {
					t.Fatalf("rejected %q: %v", tc.Note, err)
				}
				return
			}
			issue := inputIssue(t, err)
			if issue.Field != "refinement_note" || issue.Index != nil || issue.Reason != *tc.Reason {
				t.Fatalf("issue = %+v, want the note refused as %s", issue, *tc.Reason)
			}
		})
	}
}
