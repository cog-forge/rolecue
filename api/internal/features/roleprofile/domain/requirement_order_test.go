package domain

import (
	"reflect"
	"testing"
)

func req(name, target, kind string, t *Requirement) RoleRequirement {
	return RoleRequirement{Name: name, Target: target, Kind: kind, Type: t}
}

func TestSortRequirementsOrdersByLevelThenPriorityKindName(t *testing.T) {
	required, preferred := Required, Preferred
	in := []RoleRequirement{
		req("Zeta", "Unspecified", "skill", &required),
		req("Terraform", "expert", "skill", nil),
		req("beta", "Familiar", "skill", &preferred),
		req("Alpha", "Familiar", "skill", &required),
		req("Payments", "Familiar", "domain_knowledge", &required),
		req("Kafka", "Familiar", "technology", &required),
		req("Docker", "New", "skill", nil),
		req("Custom", "Mastery of everything", "skill", &required),
		req("Go", "Proficient", "skill", &required),
		req("Apple", "Unspecified", "skill", &required),
	}
	var got []string
	for _, item := range SortRequirements(in) {
		got = append(got, item.Name)
	}
	want := []string{
		"Docker",                     // New
		"Alpha", "Kafka", "Payments", // Familiar, required: skill, technology, domain, then name
		"beta",                    // Familiar, preferred
		"Go",                      // Proficient
		"Terraform",               // Expert
		"Apple", "Custom", "Zeta", // Unspecified and custom targets last, by name
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("order = %v\nwant    %v", got, want)
	}
}

func TestSortRequirementsFollowsTheScale(t *testing.T) {
	var in []RoleRequirement
	for i := len(ProficiencyScale) - 1; i >= 0; i-- {
		in = append(in, req(ProficiencyScale[i].Name, ProficiencyScale[i].Name, "skill", nil))
	}
	in = append([]RoleRequirement{req("U", Unspecified, "skill", nil)}, in...)
	got := SortRequirements(in)
	for i, level := range ProficiencyScale {
		if got[i].Name != level.Name {
			t.Fatalf("position %d = %s, want %s", i, got[i].Name, level.Name)
		}
	}
	if got[len(got)-1].Name != "U" {
		t.Errorf("Unspecified must be last, got %s", got[len(got)-1].Name)
	}
}

func TestSortRequirementsIsStable(t *testing.T) {
	in := []RoleRequirement{req("go", "Expert", "skill", nil), req("Go", "Expert", "skill", nil)}
	got := SortRequirements(in)
	if got[0].Name != "go" || got[1].Name != "Go" {
		t.Errorf("equal requirements changed order: %v", got)
	}
}
