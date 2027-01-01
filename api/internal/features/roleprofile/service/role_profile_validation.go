package service

import (
	"fmt"
	"reflect"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// ValidateRoleReview checks the reviewed Role Profile. Each refusal names the request field (the JSON
// names of RoleReview); a requirement problem names requirements.<property> and the item's index.
func ValidateRoleReview(in domain.RoleReview, confirming bool) (domain.RoleReview, error) {
	invalid := func(message string, issue apperror.FieldIssue) (domain.RoleReview, error) {
		return domain.RoleReview{}, apperror.Invalid(message, issue)
	}
	in.Title = strings.TrimSpace(in.Title)
	in.RefinementNote = strings.TrimSpace(textsafe.Clean(in.RefinementNote))
	if issue, ok := textIssue("title", in.Title, 1, 200); !ok {
		return invalid("Role title must contain 1–200 characters.", issue)
	}
	if !textsafe.Meaningful(in.Title, 2) {
		return invalid("Role title must name a role.", apperror.Field("title", apperror.ReasonInvalid))
	}
	if !boundedText(in.RefinementNote, 0, 2000) {
		return invalid("Refinement note must contain at most 2000 characters.", apperror.TooLong("refinementNote", 2000))
	}
	// Same rule as the Job Posting note: the Candidate typed it into a field that goes into the generation prompt.
	if textsafe.LooksLikeInjection(in.RefinementNote) {
		return invalid("Refinement note must describe topics, not instruct the AI.", apperror.Field("refinementNote", apperror.ReasonUnsafe))
	}
	if confirming && in.SeniorityLevel == nil {
		return invalid("Select a seniority level before confirming.", apperror.Field("seniorityLevel", apperror.ReasonRequired))
	}
	if in.SeniorityLevel != nil {
		switch *in.SeniorityLevel {
		case domain.Intern, domain.Junior, domain.Mid, domain.Senior, domain.Lead:
		default:
			return invalid("Invalid seniority level.", apperror.Field("seniorityLevel", apperror.ReasonInvalid))
		}
	}
	if len(in.Requirements) == 0 {
		return invalid("Keep between 1 and 200 technical requirements.",
			apperror.FieldIssue{Field: "requirements", Reason: apperror.ReasonTooFew, Params: map[string]int{"min": 1}})
	}
	if len(in.Requirements) > 200 {
		return invalid("Keep between 1 and 200 technical requirements.",
			apperror.FieldIssue{Field: "requirements", Reason: apperror.ReasonTooMany, Params: map[string]int{"max": 200}})
	}
	items := make([]domain.RoleRequirement, 0, len(in.Requirements))
	seen := make(map[string]domain.RoleRequirement)
	for index, item := range in.Requirements {
		at := func(property, reason string) apperror.FieldIssue {
			return apperror.Field("requirements."+property, reason).At(index)
		}
		item.Name = strings.TrimSpace(item.Name)
		item.Target = strings.TrimSpace(item.Target)
		if issue, ok := textIssue("requirements.name", item.Name, 1, 200); !ok {
			return invalid("Each requirement needs a name and preparation target.", issue.At(index))
		}
		if issue, ok := textIssue("requirements.target", item.Target, 1, 2000); !ok {
			return invalid("Each requirement needs a name and preparation target.", issue.At(index))
		}
		// A letter is required so that "....." is not a requirement; "C" and "R" stay valid names.
		if !textsafe.Meaningful(item.Name, 1) {
			return invalid("Each requirement needs a name and preparation target.", at("name", apperror.ReasonInvalid))
		}
		if !textsafe.Meaningful(item.Target, 1) {
			return invalid("Each requirement needs a name and preparation target.", at("target", apperror.ReasonInvalid))
		}
		if isSoftSkill(item.Name) {
			return invalid("Keep technical requirements only; remove behavioral or soft skills.", at("name", ReasonSoftSkill))
		}
		switch item.Kind {
		case "skill":
			if item.Category == nil || !validSkillCategory(*item.Category) {
				return invalid("Select a valid technical skill category.", at("category", apperror.ReasonInvalid))
			}
		case "technology", "domain_knowledge":
			if item.Category != nil {
				return invalid("Only skills have a category.", at("category", apperror.ReasonInvalid))
			}
		default:
			return invalid("Invalid requirement kind.", at("kind", apperror.ReasonInvalid))
		}
		if item.Type != nil && *item.Type != domain.Required && *item.Type != domain.Preferred {
			return invalid("Invalid requirement type.", at("type", apperror.ReasonInvalid))
		}
		if item.EvidenceText != nil {
			value := strings.TrimSpace(*item.EvidenceText)
			if !boundedText(value, 0, 4000) {
				return invalid("Requirement evidence is too long or invalid.", at("evidenceText", apperror.ReasonInvalid))
			}
			item.EvidenceText = &value
		}
		key := strings.ToLower(item.Name)
		if previous, ok := seen[key]; ok {
			previous.Name = item.Name
			if !reflect.DeepEqual(previous, item) {
				return invalid("Duplicate requirements have conflicting details.", at("name", apperror.ReasonDuplicate))
			}
			continue
		}
		seen[key] = item
		items = append(items, item)
	}
	in.Requirements = items
	return in, nil
}

// ReasonSoftSkill: a behavioral or soft skill in a list of technical requirements.
const ReasonSoftSkill = "soft_skill"

// textIssue checks a trimmed text against [min, max] characters and says which way it failed.
func textIssue(field, value string, min, max int) (apperror.FieldIssue, bool) {
	length := utf8.RuneCountInString(value)
	switch {
	case !utf8.ValidString(value):
		return apperror.Field(field, apperror.ReasonInvalid), false
	case length == 0 && min > 0:
		return apperror.Field(field, apperror.ReasonRequired), false
	case length < min:
		return apperror.TooShort(field, min), false
	case length > max:
		return apperror.TooLong(field, max), false
	}
	return apperror.FieldIssue{}, true
}

func boundedText(value string, min, max int) bool {
	length := utf8.RuneCountInString(value)
	return utf8.ValidString(value) && length >= min && length <= max
}

func isSoftSkill(name string) bool {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "communication", "communication skills", "teamwork", "team work", "punctuality", "time management", "interpersonal skills", "leadership", "adaptability", "work ethic", "attention to detail", "giao tiếp", "kỹ năng giao tiếp", "làm việc nhóm", "đúng giờ":
		return true
	default:
		return false
	}
}

// TargetReport counts what became of the proficiency targets while a review was built.
type TargetReport struct {
	// ModelUnspecified is the skills the model itself left Unspecified.
	ModelUnspecified int
	// Downgraded is the skills the model gave a level but no usable evidence quote for: none, or a quote that
	// does not mention the skill.
	Downgraded int
	// Kept is the skills that keep a level the model chose.
	Kept int
}

// ReviewFromExtraction builds the review without the counts; see BuildReview.
func ReviewFromExtraction(jd domain.StructuredJD) domain.RoleReview {
	review, _ := BuildReview(jd)
	return review
}

// BuildReview turns a validated extraction into a role review. The model decides each skill's target; code
// only checks what it can check mechanically. A level is kept when the model gave a quote as evidence, and a
// level without one is downgraded to Unspecified, and so is a level whose quote does not mention the skill
// (a quote about Docker cannot give Kubernetes a level). ValidateEvidence then rejects a quote that is not in
// the JD. There is no list of cue words: whether the quote supports the level is the model's judgment, guided
// by the prompt; code only checks that the quote is about this skill.
func BuildReview(jd domain.StructuredJD) (domain.RoleReview, TargetReport) {
	var report TargetReport
	result := domain.RoleReview{Title: jd.Title, SeniorityLevel: jd.SeniorityLevel, Requirements: make([]domain.RoleRequirement, 0)}
	seen := make(map[string]bool)
	for _, skill := range jd.Skills {
		category := skill.Category
		var requirement *domain.Requirement
		if skill.Requirement != "" {
			value := skill.Requirement
			requirement = &value
		}
		target := skill.Target
		if strings.TrimSpace(target) == "" {
			target = domain.Unspecified
		}
		evidence := skill.EvidenceText
		switch {
		case target == domain.Unspecified:
			report.ModelUnspecified++
		case evidence == nil || strings.TrimSpace(*evidence) == "" || !evidenceMentionsSkill(skill.Name, *evidence):
			target = domain.Unspecified
			report.Downgraded++
		default:
			report.Kept++
		}
		result.Requirements = append(result.Requirements, domain.RoleRequirement{Name: skill.Name, Target: target, Kind: "skill", Category: &category, Type: requirement, EvidenceText: evidence})
		seen[strings.ToLower(skill.Name)] = true
	}
	for _, group := range []struct {
		kind  string
		names []string
	}{{"technology", jd.Technologies}, {"domain_knowledge", jd.DomainKnowledge}} {
		for _, name := range group.names {
			if seen[strings.ToLower(name)] {
				continue
			}
			item := domain.RoleRequirement{Name: name, Target: domain.Unspecified, Kind: group.kind}
			if jd.PreferredNames[strings.ToLower(name)] {
				value := domain.Preferred
				item.Type = &value
			}
			result.Requirements = append(result.Requirements, item)
			seen[strings.ToLower(name)] = true
		}
	}
	return result, report
}

// skillAliases lists spellings of one skill that a JD uses interchangeably. Every word of a group matches
// every other word of it.
var skillAliases = [][]string{
	{"kubernetes", "k8s"},
	{"postgresql", "postgres", "psql"},
	{"golang", "go"},
	{"javascript", "js"},
	{"typescript", "ts"},
	{"mongodb", "mongo"},
	{"node.js", "nodejs", "node"},
	{"amazon web services", "aws"},
	{"google cloud", "gcp"},
	{"c#", "csharp"},
	{"continuous integration", "ci"},
}

// genericSkillWords are too common to show that a quote is about a skill on their own ("API design" must not
// match any sentence that says "design").
var genericSkillWords = map[string]bool{
	"and": true, "of": true, "the": true, "for": true, "with": true, "api": true, "apis": true,
	"design": true, "testing": true, "development": true, "programming": true, "framework": true,
	"frameworks": true, "database": true, "databases": true, "tool": true, "tools": true,
	"system": true, "systems": true, "engineering": true, "architecture": true, "management": true,
	"cloud": true, "data": true, "web": true, "automated": true, "software": true, "language": true,
}

// skillWords splits text into lowercase words, keeping the characters that belong to names such as C++, C#,
// Node.js and CI/CD.
func skillWords(text string) []string {
	words := strings.FieldsFunc(strings.ToLower(normalizeForEvidence(text)), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r) && !strings.ContainsRune("+#.", r)
	})
	for i, word := range words {
		words[i] = strings.TrimRight(word, ".")
	}
	return words
}

// evidenceMentionsSkill reports whether the quote is about this skill: it holds the whole name, a known alias
// of it, or one of its distinctive words (a long word may be a prefix of the other, Postgres and PostgreSQL).
// It does not judge whether the quote supports the level; that stays with the model.
func evidenceMentionsSkill(name, evidence string) bool {
	quote := skillWords(evidence)
	if len(quote) == 0 {
		return false
	}
	inQuote := make(map[string]bool, len(quote))
	for _, word := range quote {
		inQuote[word] = true
	}
	joined := " " + strings.Join(quote, " ") + " "
	nameWords := skillWords(name)
	if len(nameWords) == 0 {
		return false
	}
	if strings.Contains(joined, " "+strings.Join(nameWords, " ")+" ") {
		return true
	}
	for _, group := range skillAliases {
		inName := false
		for _, alias := range group {
			if strings.Contains(" "+strings.Join(nameWords, " ")+" ", " "+alias+" ") {
				inName = true
			}
		}
		if !inName {
			continue
		}
		for _, alias := range group {
			if strings.Contains(joined, " "+alias+" ") {
				return true
			}
		}
	}
	for _, word := range nameWords {
		if len(word) < 2 || genericSkillWords[word] {
			continue
		}
		if inQuote[word] {
			return true
		}
		if len(word) >= 5 {
			for _, q := range quote {
				if len(q) >= 5 && (strings.HasPrefix(q, word) || strings.HasPrefix(word, q)) {
					return true
				}
			}
		}
	}
	return false
}

// normalizeForEvidence is the comparison form ValidateEvidence uses: cleaned and single-spaced.
func normalizeForEvidence(text string) string {
	return strings.Join(strings.Fields(textsafe.Clean(text)), " ")
}

// Evidence is a quote from source data, not a second source of AI-authored facts.
func ValidateEvidence(review domain.RoleReview, raw string) error {
	// Compare against the cleaned JD: the LLM only ever saw the cleaned text (NormalizeInput).
	source := normalizeForEvidence(raw)
	for index, item := range review.Requirements {
		if item.EvidenceText == nil || strings.TrimSpace(*item.EvidenceText) == "" {
			continue
		}
		excerpt := normalizeForEvidence(*item.EvidenceText)
		if !strings.Contains(source, excerpt) {
			// The cause names the requirement position, never the excerpt itself.
			return apperror.Wrap(apperror.CodeValidation, "Requirement evidence must be an excerpt of the original job description.",
				fmt.Errorf("evidence for requirement %d not found in source text", index))
		}
	}
	return nil
}
