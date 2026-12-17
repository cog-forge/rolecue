package service

import (
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
)

func ptr(s string) *string { return &s }

func targets(review domain.RoleReview) map[string]string {
	got := make(map[string]string, len(review.Requirements))
	for _, requirement := range review.Requirements {
		got[requirement.Name] = requirement.Target
	}
	return got
}

const evalSource = "Backend Engineer. You should have a strong command of Go and solid Kubernetes knowledge. " +
	"Hands-on Docker experience is expected. Terraform is nice to have. Basic knowledge of Redis."

// The model's judgment is kept whenever its quote is really in the JD, whatever words the quote uses.
func TestBuildReviewKeepsModelTargetWithQuotedEvidence(t *testing.T) {
	jd := domain.StructuredJD{
		Title: "Backend Engineer",
		Skills: []domain.ExtractedSkill{
			{Name: "Go", Category: domain.ProgrammingLanguage, Target: "Proficient", EvidenceText: ptr("strong command of Go")},
			{Name: "Docker", Category: domain.Tool, Target: "Proficient", EvidenceText: ptr("Hands-on Docker experience is expected")},
			{Name: "Redis", Category: domain.Database, Target: "Familiar", EvidenceText: ptr("Basic knowledge of Redis")},
			{Name: "Terraform", Category: domain.Tool, Target: "Unspecified"},
		},
		Technologies: []string{}, DomainKnowledge: []string{},
	}
	review, report := BuildReview(jd)
	got := targets(review)
	for name, want := range map[string]string{"Go": "Proficient", "Docker": "Proficient", "Redis": "Familiar", "Terraform": "Unspecified"} {
		if got[name] != want {
			t.Errorf("target for %q = %q, want %q", name, got[name], want)
		}
	}
	if report != (TargetReport{Kept: 3, ModelUnspecified: 1}) {
		t.Errorf("report = %+v", report)
	}
	if err := ValidateEvidence(review, evalSource); err != nil {
		t.Errorf("evidence should validate: %v", err)
	}
}

func TestBuildReviewDowngradesLevelWithoutEvidence(t *testing.T) {
	jd := domain.StructuredJD{
		Title: "Backend Engineer",
		Skills: []domain.ExtractedSkill{
			{Name: "Kubernetes", Category: domain.Tool, Target: "Expert"},
			{Name: "Terraform", Category: domain.Tool, Target: "Proficient", EvidenceText: ptr("  ")},
			{Name: "Redis", Category: domain.Database, Target: ""},
		},
		Technologies: []string{}, DomainKnowledge: []string{},
	}
	review, report := BuildReview(jd)
	for _, requirement := range review.Requirements {
		if requirement.Target != "Unspecified" {
			t.Errorf("%s target = %q, want Unspecified", requirement.Name, requirement.Target)
		}
	}
	if report != (TargetReport{Downgraded: 2, ModelUnspecified: 1}) {
		t.Errorf("report = %+v", report)
	}
}

// A level needs a quote about this skill: a quote about Docker cannot make Kubernetes an Expert.
func TestBuildReviewDowngradesLevelWhoseQuoteIsAboutAnotherSkill(t *testing.T) {
	jd := domain.StructuredJD{
		Title: "Platform Engineer",
		Skills: []domain.ExtractedSkill{
			{Name: "Kubernetes", Category: domain.Tool, Target: "Expert", EvidenceText: ptr("Deep expertise in Docker is required")},
			{Name: "Docker", Category: domain.Tool, Target: "Expert", EvidenceText: ptr("Deep expertise in Docker is required")},
		},
		Technologies: []string{}, DomainKnowledge: []string{},
	}
	review, report := BuildReview(jd)
	got := targets(review)
	if got["Kubernetes"] != "Unspecified" || got["Docker"] != "Expert" {
		t.Errorf("targets = %v", got)
	}
	if report != (TargetReport{Kept: 1, Downgraded: 1}) {
		t.Errorf("report = %+v", report)
	}
}

func TestEvidenceMentionsSkill(t *testing.T) {
	for _, c := range []struct {
		name, quote string
		want        bool
	}{
		{"Kubernetes", "Solid Kubernetes knowledge", true},
		{"Kubernetes", "Running workloads on k8s in production", true},
		{"PostgreSQL", "strong command of Postgres", true},
		{"Redis caching", "Basic knowledge of Redis", true},
		{"Go concurrency", "You should have a strong command of Go", true},
		{"Node.js", "hands-on with Node.js services", true},
		{"C++", "advanced C++ knowledge", true},
		{"REST API design", "Deep expertise in API design", false},
		{"Kubernetes", "Deep expertise in Docker is required", false},
		{"Go", "Good to know the market", false},
		{"Spring Boot", "3+ years working with Spring Boot", true},
		{"Spring Boot", "Strong Java background", false},
		{"Terraform", "", false},
	} {
		if got := evidenceMentionsSkill(c.name, c.quote); got != c.want {
			t.Errorf("evidenceMentionsSkill(%q, %q) = %v, want %v", c.name, c.quote, got, c.want)
		}
	}
}

// A quote that is not in the JD is still rejected by the evidence gate, not silently accepted.
func TestInventedQuoteStillFailsEvidenceGate(t *testing.T) {
	jd := domain.StructuredJD{
		Title:        "Backend Engineer",
		Skills:       []domain.ExtractedSkill{{Name: "Terraform", Category: domain.Tool, Target: "Expert", EvidenceText: ptr("Terraform experts only")}},
		Technologies: []string{}, DomainKnowledge: []string{},
	}
	review, _ := BuildReview(jd)
	if err := ValidateEvidence(review, evalSource); err == nil {
		t.Fatal("invented evidence must be rejected")
	}
}

func TestCanonicalTargetIsTheProficiencyScale(t *testing.T) {
	for _, name := range []string{"new", "FAMILIAR", " Proficient ", "expert", "unspecified"} {
		if _, ok := domain.CanonicalTarget(name); !ok {
			t.Errorf("%q should be on the scale", name)
		}
	}
	if _, ok := domain.CanonicalTarget("master"); ok {
		t.Error("master is not on the scale")
	}
	if got, _ := domain.CanonicalTarget("eXpErT"); got != "Expert" {
		t.Errorf("canonical = %q", got)
	}
	if !strings.EqualFold(domain.Unspecified, "unspecified") {
		t.Fatal("unspecified constant")
	}
}

func TestValidateCandidateDropsSkillsTheModelFlagsAsNotTechnical(t *testing.T) {
	no, yes := false, true
	candidate := domain.ExtractionCandidate{
		Title: "Backend Engineer",
		Skills: []domain.ExtractedSkill{
			{Name: "Go", Category: domain.ProgrammingLanguage, Technical: &yes},
			{Name: "Kỹ năng thuyết trình", Category: domain.Other, Technical: &no},
			{Name: "Docker", Category: domain.Tool},
		},
		Technologies: []string{}, DomainKnowledge: []string{},
	}
	got, err := ValidateCandidate(candidate)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Skills) != 2 || got.Skills[0].Name != "Go" || got.Skills[1].Name != "Docker" {
		t.Errorf("skills = %+v", got.Skills)
	}
}
