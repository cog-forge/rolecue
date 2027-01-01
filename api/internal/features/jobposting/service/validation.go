package service

import (
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	roleprofileservice "github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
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
	minTitleLength     = 3
	maxSalary          = 1_000_000
	maxDetailLength    = 200
	maxNameLength      = 200
	maxRequirements    = 100
	maxRefinementNote  = 2_000
	// A question bank holds at most this many.
	maxRemovedQuestions = 100
)

func invalid(msg string) error { return apperror.New(apperror.CodeValidation, msg) }

// refuse is a VALIDATION_ERROR that names the request field, so the form can show it under that field.
func refuse(msg string, issue apperror.FieldIssue) error { return apperror.Invalid(msg, issue) }

// fieldName is how the English message names a field: "requirements[2]" for a list item.
func fieldName(issue apperror.FieldIssue) string {
	if issue.Index != nil {
		return fmt.Sprintf("%s[%d]", issue.Field, *issue.Index)
	}
	return issue.Field
}

const seniorityMessage = "seniority_level must be a built-in level (intern, junior, mid, senior, lead) or a level added to your account"

func validateCreate(in domain.CreateInput) (domain.CreateInput, error) {
	var err error
	if in.Title, err = postingTitle(in.Title); err != nil {
		return in, err
	}
	if in.RawText, err = checkJDSource(in.DocumentID, in.RawText, in.RawText != ""); err != nil {
		return in, err
	}
	if !levelShapeOK(in.SeniorityLevel) {
		return in, refuse(seniorityMessage, apperror.Field("seniority_level", apperror.ReasonInvalid))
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
	if err = checkEmploymentType(in.EmploymentType); err != nil {
		return in, err
	}
	missing := domain.MissingAmounts(in.SalaryMin, in.SalaryMax)
	if err := domain.SalaryRequired(missing...); err != nil {
		return in, err
	}
	if in.SalaryCurrency == "" {
		in.SalaryCurrency = domain.CurrencyUSD
	}
	if err := checkCurrency(in.SalaryCurrency); err != nil {
		return in, err
	}
	if err := checkNumbers(in.SalaryMin, in.SalaryMax, in.InterviewDuration); err != nil {
		return in, err
	}
	if err := checkWindow(in.InterviewWindowHours); err != nil {
		return in, err
	}
	if err := checkTargetQuestionCount(in.TargetQuestionCount); err != nil {
		return in, err
	}
	// A new posting has no question bank yet: its target question count bounds the run.
	if err := domain.CheckEarlyStopRun(in.EarlyStopRun, domain.InterviewQuestionCount(0, in.TargetQuestionCount)); err != nil {
		return in, err
	}
	if err := domain.CheckSalary(in.SalaryMin, in.SalaryMax); err != nil {
		return in, err
	}
	// The interviewer and voice are selected while preparing the posting.
	if in.RequiredAvatarID == uuid.Nil {
		return in, refuse("required_avatar_id is required", apperror.Field("required_avatar_id", apperror.ReasonRequired))
	}
	if in.RequiredVoiceID == uuid.Nil {
		return in, refuse("required_voice_id is required", apperror.Field("required_voice_id", apperror.ReasonRequired))
	}
	return in, nil
}

func validatePatch(p domain.Edit) (domain.Edit, error) {
	var err error
	if p.Title.Present {
		if p.Title.Value == nil {
			return p, refuse("title cannot be null", apperror.Field("title", apperror.ReasonRequired))
		}
		title, err := postingTitle(*p.Title.Value)
		if err != nil {
			return p, err
		}
		p.Title.Value = &title
	}
	if p.DocumentID.Present && p.DocumentID.Value == nil {
		return p, refuse("document_id cannot be null", apperror.Field("document_id", apperror.ReasonRequired))
	}
	if p.RawText.Present && p.RawText.Value == nil {
		return p, refuse("raw_text cannot be null", apperror.Field("raw_text", apperror.ReasonRequired))
	}
	if p.DocumentID.Present || p.RawText.Present {
		text, err := checkJDSource(deref(p.DocumentID.Value), deref(p.RawText.Value), p.RawText.Present)
		if err != nil {
			return p, err
		}
		if p.RawText.Present {
			p.RawText.Value = &text
		}
	}
	if p.SeniorityLevel.Present {
		if p.SeniorityLevel.Value == nil || !levelShapeOK(domain.Level(*p.SeniorityLevel.Value)) {
			return p, refuse(seniorityMessage, apperror.Field("seniority_level", apperror.ReasonInvalid))
		}
	}
	if p.Requirements.Present {
		if p.Requirements.Value == nil {
			return p, refuse("requirements cannot be null", apperror.Field("requirements", apperror.ReasonRequired))
		}
		rows, err := checkRequirements(*p.Requirements.Value)
		if err != nil {
			return p, err
		}
		p.Requirements.Value = &rows
	}
	if len(p.RemoveQuestionIDs) > 0 && (!p.KeepQuestions || len(p.RemoveQuestionIDs) > maxRemovedQuestions) {
		return p, refuse("remove_question_ids needs keep_questions and takes at most 100 ids", apperror.Field("remove_question_ids", apperror.ReasonInvalid))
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
	if err = checkEmploymentType(p.EmploymentType.Value); err != nil {
		return p, err
	}
	// The salary can change but not be cleared. A posting that never had one keeps its other fields editable:
	// only a field that was sent is checked.
	var cleared []string
	if p.SalaryMin.Present && p.SalaryMin.Value == nil {
		cleared = append(cleared, "salary_min")
	}
	if p.SalaryMax.Present && p.SalaryMax.Value == nil {
		cleared = append(cleared, "salary_max")
	}
	if p.SalaryCurrency.Present && deref(p.SalaryCurrency.Value) == "" {
		cleared = append(cleared, "salary_currency")
	}
	if err := domain.SalaryRequired(cleared...); err != nil {
		return p, err
	}
	if p.SalaryCurrency.Present {
		if err := checkCurrency(*p.SalaryCurrency.Value); err != nil {
			return p, err
		}
	}
	if err := checkNumbers(p.SalaryMin.Value, p.SalaryMax.Value, p.InterviewDuration.Value); err != nil {
		return p, err
	}
	if err := checkWindow(p.InterviewWindowHours.Value); err != nil {
		return p, err
	}
	if p.TargetQuestionCount.Present {
		if err := checkTargetQuestionCount(p.TargetQuestionCount.Value); err != nil {
			return p, err
		}
	}
	// The repository checks it again against the bank, under the posting lock.
	if err := domain.CheckEarlyStopRun(p.EarlyStopRun.Value, 0); err != nil {
		return p, err
	}
	if p.RequiredAvatarID.Present && (p.RequiredAvatarID.Value == nil || *p.RequiredAvatarID.Value == uuid.Nil) {
		return p, refuse("required_avatar_id cannot be cleared", apperror.Field("required_avatar_id", apperror.ReasonRequired))
	}
	if p.RequiredVoiceID.Present && (p.RequiredVoiceID.Value == nil || *p.RequiredVoiceID.Value == uuid.Nil) {
		return p, refuse("required_voice_id cannot be cleared", apperror.Field("required_voice_id", apperror.ReasonRequired))
	}
	return p, nil
}

func validateFilter(f domain.ListFilter) (domain.ListFilter, error) {
	for _, status := range f.Statuses {
		if !status.Valid() {
			return f, invalid("invalid status filter")
		}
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
		return refuse("document_id must be the ID of an uploaded JD PDF", apperror.Field("document_id", apperror.ReasonInvalid))
	}
	return nil
}

// checkJDSource checks that a JD is either an uploaded PDF (documentID) or typed text, never both and never
// neither. typed is whether the client sent raw_text at all. Typed text is normalized the way a Role Profile's
// pasted JD is (line breaks, NFKC, invisible characters, runs of spaces) and returned; for a PDF it returns "".
func checkJDSource(documentID, rawText string, typed bool) (string, error) {
	switch {
	case documentID != "" && typed:
		return "", refuse("give either document_id or raw_text, not both", apperror.Field("raw_text", apperror.ReasonInvalid))
	case documentID != "":
		return "", checkDocumentID(documentID)
	case !typed:
		return "", refuse("document_id or raw_text is required", apperror.Field("raw_text", apperror.ReasonRequired))
	}
	text, err := roleprofileservice.NormalizeInput(rawText)
	if err != nil {
		return "", err
	}
	if err := checkText(text); err != nil {
		return "", err
	}
	return text, nil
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
		return nil, refuse("at least one requirement is required",
			apperror.FieldIssue{Field: "requirements", Reason: apperror.ReasonTooFew, Params: map[string]int{"min": 1}})
	}
	if len(rows) > maxRequirements {
		return nil, refuse(fmt.Sprintf("at most %d requirements are allowed", maxRequirements),
			apperror.FieldIssue{Field: "requirements", Reason: apperror.ReasonTooMany, Params: map[string]int{"max": maxRequirements}})
	}
	out := make([]domain.PostingRequirement, 0, len(rows))
	seen := make(map[string]bool, len(rows))
	for index, row := range rows {
		// A blank name is refused like any other unusable one, so the form can highlight its row.
		if utf8.ValidString(row.Name) && strings.TrimSpace(row.Name) == "" {
			return nil, domain.InputInvalid(domain.InputIssue{Field: domain.FieldRequirements, Index: &index, Reason: domain.ReasonTooShort})
		}
		item := apperror.FieldIssue{Field: domain.FieldRequirements}.At(index)
		name, err := requiredText(row.Name, item, maxNameLength)
		if err != nil {
			return nil, err
		}
		if reason := nameProblem(name); reason != "" {
			return nil, domain.InputInvalid(domain.InputIssue{Field: domain.FieldRequirements, Index: &index, Reason: reason})
		}
		if !domain.ValidTarget(row.Target) {
			item.Reason = apperror.ReasonInvalid
			return nil, refuse("requirement target is invalid", item)
		}
		if row.Type != domain.Required && row.Type != domain.Preferred {
			item.Reason = apperror.ReasonInvalid
			return nil, refuse("requirement type must be required or preferred", item)
		}
		// The name alone: "Java" at two targets, kinds or priorities is still one requirement listed twice.
		key := strings.ToLower(name)
		if seen[key] {
			item.Reason = apperror.ReasonDuplicate
			return nil, refuse("requirements must not repeat the same name", item)
		}
		seen[key] = true
		out = append(out, domain.PostingRequirement{Name: name, Target: row.Target, Type: row.Type})
	}
	return out, nil
}

func checkCurrency(currency string) error {
	if !domain.ValidCurrency(currency) {
		return refuse("salary_currency must be USD", apperror.Field("salary_currency", apperror.ReasonInvalid))
	}
	return nil
}

func checkWindow(hours *int32) error {
	if hours != nil && (*hours < domain.MinInterviewWindowHours || *hours > domain.MaxInterviewWindowHours) {
		return refuse("interview_window_hours must be from 1 to 336",
			apperror.OutOfRange("interview_window_hours", int(domain.MinInterviewWindowHours), int(domain.MaxInterviewWindowHours)))
	}
	return nil
}

func checkNumbers(salaryMin, salaryMax, duration *int32) error {
	for _, salary := range []struct {
		field string
		value *int32
	}{{"salary_min", salaryMin}, {"salary_max", salaryMax}} {
		if salary.value != nil && *salary.value > maxSalary {
			return apperror.New(apperror.CodeJobPostingSalaryInvalid, "enter a salary of at most 1,000,000 USD").
				WithFields(apperror.Field(salary.field, apperror.ReasonOutOfRange))
		}
		if salary.value != nil && *salary.value < 0 {
			return apperror.New(apperror.CodeJobPostingSalaryInvalid, "enter the salary as a whole number, 0 or more").
				WithFields(apperror.Field(salary.field, apperror.ReasonOutOfRange))
		}
	}
	if duration != nil && (*duration < 1 || *duration > domain.MaxInterviewDurationMinutes) {
		return domain.ErrInterviewDuration
	}
	return nil
}

func checkTargetQuestionCount(target *int32) error {
	if target != nil && (*target < domain.MinTargetQuestionCount || *target > domain.MaxTargetQuestionCount) {
		return refuse(fmt.Sprintf("target_question_count must be between %d and %d", domain.MinTargetQuestionCount, domain.MaxTargetQuestionCount),
			apperror.OutOfRange("target_question_count", domain.MinTargetQuestionCount, domain.MaxTargetQuestionCount))
	}
	return nil
}

// postingTitle refuses a title nobody could read: one or two characters, or no letter at all.
func postingTitle(value string) (string, error) {
	title, err := requiredText(value, apperror.FieldIssue{Field: "title"}, maxTitleLength)
	if err != nil {
		return "", err
	}
	if utf8.RuneCountInString(title) < minTitleLength || strings.IndexFunc(title, unicode.IsLetter) < 0 {
		return "", refuse("title must be at least 3 characters and contain a letter",
			apperror.FieldIssue{Field: "title", Reason: apperror.ReasonTooShort})
	}
	return title, nil
}

// requiredText trims a required text field; at names the field (and list item) an error refers to.
func requiredText(value string, at apperror.FieldIssue, max int) (string, error) {
	if !utf8.ValidString(value) {
		at.Reason = apperror.ReasonInvalid
		return "", refuse(fieldName(at)+" must be valid UTF-8", at)
	}
	value = strings.TrimSpace(value)
	if value == "" {
		at.Reason = apperror.ReasonRequired
		return "", refuse(fieldName(at)+" is required", at)
	}
	if utf8.RuneCountInString(value) > max {
		at.Reason, at.Params = apperror.ReasonTooLong, map[string]int{"max": max}
		return "", refuse(fmt.Sprintf("%s must be at most %d characters", fieldName(at), max), at)
	}
	return value, nil
}

// optionalText trims a nullable string and turns an empty one into nil.
func optionalText(value *string, field string) (*string, error) {
	if value == nil {
		return nil, nil
	}
	if !utf8.ValidString(*value) {
		return nil, refuse(field+" must be valid UTF-8", apperror.Field(field, apperror.ReasonInvalid))
	}
	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil, nil
	}
	// "!!!" is not a place or a kind of employment. A search term may be anything.
	if field != "search" && !textsafe.Meaningful(trimmed, 1) {
		return nil, refuse(field+" must contain a letter", apperror.Field(field, apperror.ReasonInvalid))
	}
	if utf8.RuneCountInString(trimmed) > maxDetailLength {
		return nil, refuse(fmt.Sprintf("%s must be at most %d characters", field, maxDetailLength), apperror.TooLong(field, maxDetailLength))
	}
	return &trimmed, nil
}

// checkEmploymentType accepts the kinds the form and the job board know, however they are spelled.
func checkEmploymentType(value *string) error {
	if value == nil {
		return nil
	}
	switch strings.NewReplacer("-", "", "_", "", " ", "").Replace(strings.ToLower(*value)) {
	case "fulltime", "parttime", "contract", "internship", "freelance":
		return nil
	}
	return refuse("employment_type is not one of the known kinds", apperror.Field("employment_type", apperror.ReasonInvalid))
}

// refinementNote trims the optional generation guidance; an empty note means none.
func refinementNote(value string) (string, error) {
	if !utf8.ValidString(value) || strings.ContainsRune(value, 0) {
		return "", refuse("refinement_note must be valid UTF-8 without NUL characters", apperror.Field(domain.FieldRefinementNote, apperror.ReasonInvalid))
	}
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > maxRefinementNote {
		return "", refuse(fmt.Sprintf("refinement_note must be at most %d characters", maxRefinementNote), apperror.TooLong(domain.FieldRefinementNote, maxRefinementNote))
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
