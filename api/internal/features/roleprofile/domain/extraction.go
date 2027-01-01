package domain

import "strings"

// Seniority is optional: nil means the JD supplies insufficient evidence.
type Seniority string

const (
	Intern Seniority = "intern"
	Junior Seniority = "junior"
	Mid    Seniority = "mid"
	Senior Seniority = "senior"
	Lead   Seniority = "lead"
)

type SkillCategory string

const (
	ProgrammingLanguage SkillCategory = "programming_language"
	Framework           SkillCategory = "framework"
	Database            SkillCategory = "database"
	Tool                SkillCategory = "tool"
	Technology          SkillCategory = "technology"
	Other               SkillCategory = "other"
)

type Requirement string

const (
	Required  Requirement = "required"
	Preferred Requirement = "preferred"
)

// Unspecified is the target of a skill whose proficiency the JD does not state.
const Unspecified = "Unspecified"

// ProficiencyLevel is one target a skill can have. Meaning is shown to the model, so it is the single
// definition of the scale: the prompt and the validator are both generated from ProficiencyScale.
type ProficiencyLevel struct {
	Name    string
	Meaning string
}

// ProficiencyScale lists the levels from lowest to highest. Unspecified is not a level: it is the answer when
// no level is supported by the JD.
var ProficiencyScale = []ProficiencyLevel{
	{"New", "no prior experience is needed; the candidate will learn it (beginner, will be taught, no experience required)"},
	{"Familiar", "knows the concepts and has used it lightly or occasionally (basic or working knowledge, understanding of, exposure to, awareness of, familiarity with, has used it, up to about 1 year)"},
	{"Proficient", "can use it independently and productively in real work (proficient, strong or solid command, good knowledge, hands-on or production experience, comfortable with, about 2 to 5 years)"},
	{"Expert", "deep mastery; designs, owns or teaches it and handles hard cases (expert, deep or advanced knowledge, mastery, in-depth, thorough, architect-level, about 6 or more years)"},
}

// CanonicalTarget returns the scale name for a case-insensitive target, or false when it is not on the scale.
// Unspecified is accepted.
func CanonicalTarget(target string) (string, bool) {
	target = strings.TrimSpace(target)
	if strings.EqualFold(target, Unspecified) {
		return Unspecified, true
	}
	for _, level := range ProficiencyScale {
		if strings.EqualFold(target, level.Name) {
			return level.Name, true
		}
	}
	return "", false
}

type ExtractedSkill struct {
	Target string `json:"target,omitempty"`
	// Technical is the model's judgment that the skill is a technical competency rather than a soft skill. Nil
	// means the model did not say, which counts as technical. It is never stored.
	Technical *bool `json:"isTechnical,omitempty"`
	// Reason is the model's one-line justification of Target. It is for diagnostics and never stored.
	Reason       string        `json:"reason,omitempty"`
	EvidenceText *string       `json:"evidenceText,omitempty"`
	Name         string        `json:"name"`
	Category     SkillCategory `json:"category"`
	// Empty means the JD does not state whether the skill is required or preferred.
	Requirement Requirement `json:"requirement,omitempty"`
}

// ExtractionCandidate is an untrusted proposal, including when decoded successfully.
// Nil collections indicate missing/null structural data; empty arrays are valid.
type ExtractionCandidate struct {
	// DocumentType and SoftwareRole are the model's judgment of what was sent. Empty and nil mean it did
	// not say, which refuses nothing.
	DocumentType string `json:"documentType,omitempty"`
	SoftwareRole *bool  `json:"isSoftwareRole,omitempty"`

	Title           string           `json:"title"`
	SeniorityLevel  *Seniority       `json:"seniorityLevel,omitempty"`
	Skills          []ExtractedSkill `json:"skills"`
	Technologies    []string         `json:"technologies"`
	DomainKnowledge []string         `json:"domainKnowledge"`
	// PreferredNames holds, in lower case, the technologies and domains the JD only calls nice to have. The
	// server reads it from the JD; it is never part of the model's reply.
	PreferredNames map[string]bool `json:"-"`
}

// StructuredJD is returned only after deterministic domain validation.
type StructuredJD struct {
	Title           string           `json:"title"`
	SeniorityLevel  *Seniority       `json:"seniorityLevel,omitempty"`
	Skills          []ExtractedSkill `json:"skills"`
	Technologies    []string         `json:"technologies"`
	DomainKnowledge []string         `json:"domainKnowledge"`
	PreferredNames  map[string]bool  `json:"-"`
}
