package domain

import (
	"slices"
	"strings"
)

// levelRank orders targets along ProficiencyScale, lowest first (New, Familiar, Proficient, Expert).
// Unspecified and any custom target the scale does not know come last, after Expert.
func levelRank(target string) int {
	canonical, ok := CanonicalTarget(target)
	if ok {
		for i, level := range ProficiencyScale {
			if level.Name == canonical {
				return i
			}
		}
	}
	return len(ProficiencyScale)
}

func priorityRank(t *Requirement) int {
	switch {
	case t == nil:
		return 2
	case *t == Required:
		return 0
	default:
		return 1
	}
}

func kindRank(kind string) int {
	switch kind {
	case "skill":
		return 0
	case "technology":
		return 1
	default:
		return 2
	}
}

// SortRequirements orders requirements in place, and returns them for convenience. The order is:
//  1. level, lowest first along ProficiencyScale, with Unspecified (and custom targets) last;
//  2. priority: required, then preferred, then not stated;
//  3. kind: skills, technologies, domain knowledge;
//  4. name, case-insensitive.
//
// The sort is stable, so equal requirements keep their relative order.
func SortRequirements(items []RoleRequirement) []RoleRequirement {
	slices.SortStableFunc(items, func(a, b RoleRequirement) int {
		if d := levelRank(a.Target) - levelRank(b.Target); d != 0 {
			return d
		}
		if d := priorityRank(a.Type) - priorityRank(b.Type); d != 0 {
			return d
		}
		if d := kindRank(a.Kind) - kindRank(b.Kind); d != 0 {
			return d
		}
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return items
}
