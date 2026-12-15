package service

import (
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// The JD text uses the same range as the Candidate JD flow. The other caps only bound storage and
// payload size; they are not product rules.
const (
	MinTextLength      = 100
	MaxTextLength      = 20_000
	maxStoredTextBytes = 4 * MaxTextLength
	maxTitleLength     = 200
	maxDetailLength    = 200
	maxNameLength      = 200
	maxRequirements    = 100
	maxRefinementNote  = 2_000
)

func invalid(msg string) error { return apperror.New(apperror.CodeValidation, msg) }

func validateCreate(in domain.CreateInput) (domain.CreateInput, error) {
	var err error
	if in.Title, err = requiredText(in.Title, "title", maxTitleLength); err != nil {
		return in, err
	}
	if err := checkDocumentID(in.DocumentID); err != nil {
		return in, err
	}
	if !levelShapeOK(in.SeniorityLevel) {
		return in, invalid("seniority_level must be a built-in level (intern, junior, mid, senior, lead) or a level added to your account")
	}
	if in.Requirements, err = checkRequirements(in.Requirements); err != nil {
		return in, err
	}
	if in.RefinementNote, err = refinementNote(in.RefinementNote); err != nil {
		return in, err
	}
	if in.Location, err = optionalText(in.Location, "location"); err != nil {
		return in, err
	}
	if in.EmploymentType, err = optionalText(in.EmploymentType, "employment_type"); err != nil {
		return in, err
	}
	if err := checkNumbers(in.SalaryMin, in.SalaryMax, in.InterviewDuration); err != nil {
		return in, err
	}
	if err := checkTargetQuestionCount(in.TargetQuestionCount); err != nil {
		return in, err
	}
	if err := domain.CheckSalary(in.SalaryMin, in.SalaryMax); err != nil {
		return in, err
	}
	// The interviewer and voice are selected while preparing the posting.
	if in.RequiredAvatarID == uuid.Nil {
		return in, invalid("required_avatar_id is required")
	}
	if in.RequiredVoiceID == uuid.Nil {
		return in, invalid("required_voice_id is required")
	}
	return in, nil
}

func validatePatch(p domain.Edit) (domain.Edit, error) {
	var err error
	if p.Title.Present {
		if p.Title.Value == nil {
			return p, invalid("title cannot be null")
		}
		title, err := requiredText(*p.Title.Value, "title", maxTitleLength)
		if err != nil {
			return p, err
		}
		p.Title.Value = &title
	}
	if p.DocumentID.Present {
		if p.DocumentID.Value == nil {
			return p, invalid("document_id cannot be null")
		}
		if err := checkDocumentID(*p.DocumentID.Value); err != nil {
			return p, err
		}
	}
	if p.SeniorityLevel.Present {
		if p.SeniorityLevel.Value == nil || !levelShapeOK(domain.Level(*p.SeniorityLevel.Value)) {
			return p, invalid("seniority_level must be a built-in level (intern, junior, mid, senior, lead) or a level added to your account")
		}
	}
	if p.Requirements.Present {
		if p.Requirements.Value == nil {
			return p, invalid("requirements cannot be null")
		}
		rows, err := checkRequirements(*p.Requirements.Value)
		if err != nil {
			return p, err
		}
		p.Requirements.Value = &rows
	}
	if p.RefinementNote.Present {
		// null clears the note, like an empty one.
		note := ""
		if p.RefinementNote.Value != nil {
			note = *p.RefinementNote.Value
		}
		if note, err = refinementNote(note); err != nil {
			return p, err
		}
		p.RefinementNote.Value = &note
	}
	if p.Location.Value, err = optionalText(p.Location.Value, "location"); err != nil {
		return p, err
	}
	if p.EmploymentType.Value, err = optionalText(p.EmploymentType.Value, "employment_type"); err != nil {
		return p, err
	}
	if err := checkNumbers(p.SalaryMin.Value, p.SalaryMax.Value, p.InterviewDuration.Value); err != nil {
		return p, err
	}
	if p.TargetQuestionCount.Present {
		if err := checkTargetQuestionCount(p.TargetQuestionCount.Value); err != nil {
			return p, err
		}
	}
	if p.RequiredAvatarID.Present && (p.RequiredAvatarID.Value == nil || *p.RequiredAvatarID.Value == uuid.Nil) {
		return p, invalid("required_avatar_id cannot be cleared")
	}
	if p.RequiredVoiceID.Present && (p.RequiredVoiceID.Value == nil || *p.RequiredVoiceID.Value == uuid.Nil) {
		return p, invalid("required_voice_id cannot be cleared")
	}
	return p, nil
}

func validateFilter(f domain.ListFilter) (domain.ListFilter, error) {
	if f.Status != nil && !f.Status.Valid() {
		return f, invalid("invalid status filter")
	}
	if !domain.ValidSort(f.Sort) {
		return f, invalid("invalid sort")
	}
	search, err := optionalText(f.Search, "search")
	if err != nil {
		return f, err
	}
	f.Search = search
	if search != nil {
		// ILIKE treats % and _ as wildcards; a search for them should match them literally.
		escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(*search)
		f.Search = &escaped
	}
	return f, nil
}

// checkDocumentID accepts only the UUID keys UploadDocument hands out, so a client cannot point a
// posting at an arbitrary storage path.
func checkDocumentID(id string) error {
	if _, err := uuid.Parse(id); err != nil || len(id) != 36 {
		return invalid("document_id must be the ID of an uploaded JD PDF")
	}
	return nil
}

// checkText bounds the JD text the same way the Candidate JD flow does. Whitespace is not trimmed:
// the original text is what gets stored and shown back.
func checkText(raw string) error {
	if !utf8.ValidString(raw) {
		return apperror.New(apperror.CodeInvalidJDInput, "Job description input is invalid.")
	}
	length := utf8.RuneCountInString(strings.TrimSpace(raw))
	switch {
	case length < MinTextLength:
		return apperror.New(apperror.CodeJDTooShort, "Job description must contain at least 100 Unicode characters.")
	case length > MaxTextLength || len(raw) > maxStoredTextBytes:
		return apperror.New(apperror.CodeJDTooLong, "Job description must contain at most 20000 Unicode characters.")
	}
	return nil
}

// checkRequirements trims and checks the confirmed requirements. At least one is needed, since the
// question bank is generated from them.
func checkRequirements(rows []domain.PostingRequirement) ([]domain.PostingRequirement, error) {
	if len(rows) == 0 {
		return nil, invalid("at least one requirement is required")
	}
	if len(rows) > maxRequirements {
		return nil, invalid(fmt.Sprintf("at most %d requirements are allowed", maxRequirements))
	}
	out := make([]domain.PostingRequirement, 0, len(rows))
	seen := make(map[string]bool, len(rows))
	for index, row := range rows {
		// A blank name is refused like any other unusable one, so the form can highlight its row.
		if utf8.ValidString(row.Name) && strings.TrimSpace(row.Name) == "" {
			return nil, domain.InputInvalid(domain.InputIssue{Field: domain.FieldRequirements, Index: &index, Reason: domain.ReasonTooShort})
		}
		name, err := requiredText(row.Name, "requirement name", maxNameLength)
		if err != nil {
			return nil, err
		}
		if reason := nameProblem(name); reason != "" {
			return nil, domain.InputInvalid(domain.InputIssue{Field: domain.FieldRequirements, Index: &index, Reason: reason})
		}
		if !domain.ValidTarget(row.Target) {
			return nil, invalid("requirement target is invalid")
		}
		if row.Type != domain.Required && row.Type != domain.Preferred {
			return nil, invalid("requirement type must be required or preferred")
		}
		key := strings.ToLower(name) + "\x00" + row.Target
		if seen[key] {
			return nil, invalid("requirements must not repeat the same name and target")
		}
		seen[key] = true
		out = append(out, domain.PostingRequirement{Name: name, Target: row.Target, Type: row.Type})
	}
	return out, nil
}

func checkNumbers(salaryMin, salaryMax, duration *int32) error {
	if (salaryMin != nil && *salaryMin < 0) || (salaryMax != nil && *salaryMax < 0) {
		return apperror.New(apperror.CodeJobPostingSalaryInvalid, "enter the salary as a whole number, 0 or more")
	}
	if duration != nil && (*duration < 1 || *duration > domain.MaxInterviewDurationMinutes) {
		return domain.ErrInterviewDuration
	}
	return nil
}

func checkTargetQuestionCount(target *int32) error {
	if target != nil && (*target < domain.MinTargetQuestionCount || *target > domain.MaxTargetQuestionCount) {
		return invalid(fmt.Sprintf("target_question_count must be between %d and %d", domain.MinTargetQuestionCount, domain.MaxTargetQuestionCount))
	}
	return nil
}

func requiredText(value, field string, max int) (string, error) {
	if !utf8.ValidString(value) {
		return "", invalid(field + " must be valid UTF-8")
	}
	value = strings.TrimSpace(value)
	if value == "" {
		return "", invalid(field + " is required")
	}
	if utf8.RuneCountInString(value) > max {
		return "", invalid(fmt.Sprintf("%s must be at most %d characters", field, max))
	}
	return value, nil
}

// optionalText trims a nullable string and turns an empty one into nil.
func optionalText(value *string, field string) (*string, error) {
	if value == nil {
		return nil, nil
	}
	if !utf8.ValidString(*value) {
		return nil, invalid(field + " must be valid UTF-8")
	}
	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(trimmed) > maxDetailLength {
		return nil, invalid(fmt.Sprintf("%s must be at most %d characters", field, maxDetailLength))
	}
	return &trimmed, nil
}

// refinementNote trims the optional generation guidance; an empty note means none.
func refinementNote(value string) (string, error) {
	if !utf8.ValidString(value) || strings.ContainsRune(value, 0) {
		return "", invalid("refinement_note must be valid UTF-8 without NUL characters")
	}
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > maxRefinementNote {
		return "", invalid(fmt.Sprintf("refinement_note must be at most %d characters", maxRefinementNote))
	}
	// Elsewhere text that looks like an injection is flagged and kept. Here the Recruiter typed it
	// directly into a field that is placed in the generation prompt, so it is refused.
	if textsafe.LooksLikeInjection(value) {
		return "", domain.InputInvalid(domain.InputIssue{Field: domain.FieldRefinementNote, Reason: domain.ReasonInjection})
	}
	return value, nil
}

// minNameRunes is the shortest requirement name, except for the one-letter languages in singleLetterNames.
const (
	minNameRunes = 2
	// minRepeatedRunes is the length from which one character repeated is refused ("aaaa").
	minRepeatedRunes = 4
)

// singleLetterNames are real one-letter languages; every other single character is refused.
var singleLetterNames = map[string]bool{"c": true, "r": true}

// nameProblem applies the deterministic rules to a trimmed requirement name and returns the reason it is
// refused, or "" when it passes. It sends nothing to a model: the plausibility of a well-formed name is the
// job of the Clef check. The rules run on the cleaned text, so invisible characters cannot hide a problem.
func nameProblem(name string) string {
	clean := strings.TrimSpace(textsafe.Clean(name))
	length := utf8.RuneCountInString(clean)
	if length < minNameRunes && !singleLetterNames[strings.ToLower(clean)] {
		return domain.ReasonTooShort
	}
	// A phone number has no letters, so the contact rule comes before the letter rule.
	if textsafe.LooksLikeContact(clean) {
		return domain.ReasonContact
	}
	if !strings.ContainsFunc(clean, unicode.IsLetter) {
		return domain.ReasonNoLetter
	}
	if repeatsOneCharacter(clean) {
		return domain.ReasonRepeated
	}
	if textsafe.LooksLikeInjection(clean) {
		return domain.ReasonInjection
	}
	return ""
}

// repeatsOneCharacter reports whether the name, ignoring spaces and case, is one character repeated at least
// minRepeatedRunes times.
func repeatsOneCharacter(name string) bool {
	var first rune
	count := 0
	for _, r := range strings.ToLower(name) {
		if unicode.IsSpace(r) {
			continue
		}
		if count == 0 {
			first = r
		} else if r != first {
			return false
		}
		count++
	}
	return count >= minRepeatedRunes
}

// levelShapeOK accepts the built-in levels and the name of a level the recruiter added. Whether that name exists
// for this account is checked where the level is looked up, so another account's level can never be used.
func levelShapeOK(l domain.Level) bool {
	if l.Valid() {
		return true
	}
	name := strings.TrimSpace(string(l))
	return name != "" && name == string(l) && utf8.RuneCountInString(name) <= 40
}
