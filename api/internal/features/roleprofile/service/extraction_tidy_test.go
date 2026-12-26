package service

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
)

const tidyJD = "Solid knowledge of:\n+ MVC 5, Web API 2.2\n+ .NET Core 2.0+\n+ Entity Framework\nNice to have: hands-on experience with Azure."

func tidySkill(name, evidence string, requirement domain.Requirement) domain.ExtractedSkill {
	return domain.ExtractedSkill{Name: name, Category: domain.Tool, Requirement: requirement, EvidenceText: &evidence, Target: "Proficient"}
}

func TestTidyCandidateReadsOtherWordsForThePriority(t *testing.T) {
	for given, want := range map[domain.Requirement]domain.Requirement{
		"required": domain.Required, "Must-have": domain.Required, "nice to have": domain.Preferred,
		"nice_to_have": domain.Preferred, "optional": domain.Preferred, "": "", "whatever": "",
	} {
		got := TidyCandidate(domain.ExtractionCandidate{Skills: []domain.ExtractedSkill{tidySkill("Azure", "hands-on experience with Azure", given)}}, tidyJD)
		if got.Skills[0].Requirement != want {
			t.Errorf("%q became %q, want %q", given, got.Skills[0].Requirement, want)
		}
	}
}

func TestTidyCandidateDropsAQuoteTheJDDoesNotHold(t *testing.T) {
	c := domain.ExtractionCandidate{Title: ".NET Developer", Technologies: []string{}, DomainKnowledge: []string{}, Skills: []domain.ExtractedSkill{
		tidySkill("MVC 5", "Solid knowledge of:\n+ MVC 5, Web API 2.2", domain.Required),
		tidySkill("Entity Framework", "Solid knowledge of:\n+ Entity Framework", domain.Required),
	}}
	got := TidyCandidate(c, tidyJD)
	if got.Skills[0].EvidenceText == nil || got.Skills[0].Target != "Proficient" {
		t.Errorf("a real quote was changed: %+v", got.Skills[0])
	}
	if got.Skills[1].EvidenceText != nil || got.Skills[1].Target != domain.Unspecified {
		t.Errorf("a joined quote kept its level: %+v", got.Skills[1])
	}
	structured, err := ValidateCandidate(got)
	if err != nil {
		t.Fatal(err)
	}
	if err := ValidateEvidence(ReviewFromExtraction(structured), tidyJD); err != nil {
		t.Fatalf("one joined quote still rejects the whole JD: %v", err)
	}
}

func TestTidyCandidateStillRejectsAnInventedSkill(t *testing.T) {
	c := domain.ExtractionCandidate{Title: "Dev", Technologies: []string{}, DomainKnowledge: []string{}, Skills: []domain.ExtractedSkill{
		tidySkill("Kubernetes", "Deep expertise in Kubernetes", domain.Required),
	}}
	structured, err := ValidateCandidate(TidyCandidate(c, tidyJD))
	if err != nil {
		t.Fatal(err)
	}
	if err := ValidateEvidence(ReviewFromExtraction(structured), tidyJD); err == nil {
		t.Fatal("a skill the JD never mentions was accepted")
	}
}
