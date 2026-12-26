package ai

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
)

const (
	// moderationMinResults is how many rules a reply must answer to be used. With fewer, the next provider is
	// asked instead of showing the Administrator a review that is mostly unchecked.
	moderationMinResults = 10

	moderationMaxSummaryRunes    = 1000
	moderationMaxEvidenceRunes   = 300
	moderationMaxSuggestionRunes = 500
	moderationMaxFieldRunes      = 200
)

// ruleFields are the compared fields each rule is about.
var ruleFields = map[string][]string{
	"JP-06": {"company"},
	"JP-07": {"title", "seniority_level"},
	"JP-08": {"salary", "location", "employment_type"},
}

// questionRules can only be judged on the interview questions.
var questionRules = []string{"JP-11", "JP-12", "JP-13"}

// moderationTexts are the sentences the backend adds itself, in the Administrator's language.
type moderationTexts struct {
	mismatch        string // posting value, JD value
	notOnPosting    string // JD value
	compareCurrency string // posting value, JD value
	questionsRead   string // read, total
	salaryMissing   string
	answerMissing   string
}

var moderationTextsBy = map[string]moderationTexts{
	"en": {
		mismatch:        "The posting says “%s” but the JD says “%s”. Make the two match.",
		notOnPosting:    "The JD says “%s” but the posting leaves this field empty. Fill it in.",
		compareCurrency: "The posting says “%s” and the JD says “%s”. Nothing is converted, compare the two by hand.",
		questionsRead:   "Only the first %d of %d questions were checked. Read the others before deciding.",
		salaryMissing:   "The posting has no full salary range. Fill in both the minimum and the maximum.",
		answerMissing:   "At least one interview question has no reference answer. Add the missing ones.",
	},
	"vi": {
		mismatch:        "Tin ghi “%s” nhưng JD ghi “%s”. Cần sửa cho khớp.",
		notOnPosting:    "JD ghi “%s” nhưng tin để trống mục này. Cần điền thêm.",
		compareCurrency: "Tin ghi “%s”, JD ghi “%s”. Hệ thống không quy đổi tiền, hãy so sánh bằng tay.",
		questionsRead:   "Mới kiểm tra %d câu hỏi đầu trong tổng số %d câu. Hãy đọc các câu còn lại trước khi quyết định.",
		salaryMissing:   "Tin chưa có đủ khoảng lương. Hãy điền cả mức tối thiểu và mức tối đa.",
		answerMissing:   "Có câu hỏi phỏng vấn chưa có đáp án mẫu. Hãy bổ sung đáp án còn thiếu.",
	},
}

type modelCheck struct {
	RuleID     string `json:"rule_id"`
	Status     string `json:"status"`
	Evidence   string `json:"evidence"`
	Suggestion string `json:"suggestion"`
}

type moderationReply struct {
	// Entries are decoded one by one, so one malformed entry does not lose the others.
	PolicyChecks    []json.RawMessage `json:"policy_checks"`
	FieldComparison []json.RawMessage `json:"field_comparison"`
	Summary         string            `json:"summary"`
}

// moderationReviewResult turns the model's reply into the review the Administrator sees. The model's word is
// never enough: a quote must be in the posting, a field difference must survive normalisation, and the
// recommendation is computed here. An error means the reply is unusable and another provider should be asked.
func moderationReviewResult(raw string, p domain.ReviewPosting, in moderationInput, language string) (domain.AIReviewSummary, error) {
	reply, err := parseModerationReply(raw)
	if err != nil {
		return domain.AIReviewSummary{}, err
	}
	answered := modelChecks(reply.PolicyChecks)
	if len(answered) < moderationMinResults {
		return domain.AIReviewSummary{}, fmt.Errorf("moderation review answered %d rules, want at least %d", len(answered), moderationMinResults)
	}
	summary := cleanModelText(reply.Summary, moderationMaxSummaryRunes)
	if summary == "" {
		return domain.AIReviewSummary{}, fmt.Errorf("missing moderation review summary")
	}

	text := moderationTextsBy[language]
	fields := compareFields(p, in, reply.FieldComparison)
	checks := make([]domain.PolicyCheck, 0, len(postingpolicy.Rules()))
	for _, rule := range postingpolicy.Rules() {
		check, ok := answered[rule.ID]
		if !ok {
			check.Status = domain.CheckUnchecked
		}
		result := domain.PolicyCheck{RuleID: rule.ID, Severity: string(rule.Severity), Status: check.Status}
		if check.Status != domain.CheckPass && check.Status != domain.CheckUnchecked {
			result.Suggestion = cleanModelText(check.Suggestion, moderationMaxSuggestionRunes)
		}
		// The order matters: the raw quote says what a finding is about, so it is read before unverified quotes
		// are dropped; what the backend found itself is added last.
		settleFieldFinding(&result, check.Evidence, p, fields, in, text)
		verifyEvidence(&result, check.Evidence, p, in)
		raiseForMismatches(&result, fields, in, text)
		raiseForMissing(&result, p, text)
		limitToQuestionsRead(&result, p, in, text)
		checks = append(checks, result)
	}

	out := domain.AIReviewSummary{
		Summary:         summary,
		Language:        language,
		PolicyVersion:   postingpolicy.Version(),
		PolicyChecks:    checks,
		FieldComparison: make([]domain.FieldComparison, 0, len(fields)),
		JDTruncated:     in.jdTruncated,
	}
	for _, field := range fields {
		out.FieldComparison = append(out.FieldComparison, field.FieldComparison)
	}
	out.Recommendation = recommend(out.PolicyChecks, out.FieldComparison, in.jd == "" || in.jdTruncated)
	return out, nil
}

// parseModerationReply reads the JSON object of a reply, with or without markdown fences or prose around it.
func parseModerationReply(raw string) (moderationReply, error) {
	start, end := strings.Index(raw, "{"), strings.LastIndex(raw, "}")
	if start < 0 || end < start {
		return moderationReply{}, fmt.Errorf("no JSON object in the moderation review")
	}
	var reply moderationReply
	if err := json.Unmarshal([]byte(raw[start:end+1]), &reply); err != nil {
		return moderationReply{}, fmt.Errorf("invalid moderation review JSON: %w", err)
	}
	return reply, nil
}

// modelChecks keeps the first usable result of each known rule.
func modelChecks(raw []json.RawMessage) map[string]modelCheck {
	checks := map[string]modelCheck{}
	for _, item := range raw {
		var check modelCheck
		if json.Unmarshal(item, &check) != nil {
			continue
		}
		check.RuleID = strings.ToUpper(strings.TrimSpace(check.RuleID))
		check.Status = strings.ToLower(strings.TrimSpace(check.Status))
		switch check.Status {
		case domain.CheckPass, domain.CheckWarning, domain.CheckViolation, domain.CheckInsufficientData:
		default:
			continue
		}
		if _, known := postingpolicy.Find(check.RuleID); !known {
			continue
		}
		if _, seen := checks[check.RuleID]; !seen {
			checks[check.RuleID] = check
		}
	}
	return checks
}

func cleanModelText(text string, maxRunes int) string {
	return strings.TrimSpace(textsafe.Truncate(textsafe.SanitizeOutput(text), maxRunes))
}

func isFinding(status string) bool {
	return status == domain.CheckWarning || status == domain.CheckViolation
}

// settleFieldFinding takes back a finding whose only reason is a difference that is none: a field the backend
// settled as the same value, a salary in another currency, which nobody converts, or a salary the JD is silent
// about while the posting has a full range.
func settleFieldFinding(check *domain.PolicyCheck, quote string, p domain.ReviewPosting, fields []comparedField, in moderationInput, text moderationTexts) {
	var foreignSalary *comparedField
	groundless := false // the quote only points at such a difference
	unquotedSalary, compared := false, true
	for i, field := range fields {
		if !slices.Contains(ruleFields[check.RuleID], field.Field) {
			continue
		}
		compared = compared && field.Result != domain.CompareUnchecked
		switch {
		case field.Result == domain.CompareMismatch:
			return
		case field.Field == "salary" && field.Result == domain.CompareNotInJD:
			unquotedSalary = strings.TrimSpace(quote) == ""
		case field.Result == domain.CompareDifferentCurrency:
			foreignSalary = &fields[i]
			groundless = groundless || quotesField(quote, field)
		case field.settled:
			groundless = groundless || quotesField(quote, field)
		}
	}
	groundless = groundless || unquotedSalary && compared && foreignSalary == nil
	// A range the posting itself leaves out is a finding of its own.
	if isFinding(check.Status) && (!groundless || check.RuleID == "JP-08" && salaryMissing(p)) {
		return
	}
	switch {
	case foreignSalary != nil:
		if check.Status != domain.CheckInsufficientData || check.Suggestion == "" {
			check.Suggestion = fmt.Sprintf(text.compareCurrency, foreignSalary.PostingValue, foreignSalary.JDValue)
		}
		check.Status = domain.CheckInsufficientData
		check.Evidence, _ = findQuote(foreignSalary.JDValue, []string{in.jd})
	case isFinding(check.Status):
		check.Status, check.Suggestion = domain.CheckPass, ""
	}
}

// quotesField reports whether a quote holds the value of the field and nothing else, apart from a label such as
// "Địa điểm: TP.HCM".
func quotesField(quote string, field comparedField) bool {
	folded, jd := foldText(quote), foldText(field.JDValue)
	switch {
	case folded == "":
		return false
	case folded == jd || folded == foldText(field.PostingValue):
		return true
	case field.Field == "salary":
		return strings.Contains(folded, jd) || strings.Contains(jd, folded)
	}
	return len(currenciesIn(quote)) == 0 && sameValue(field.Field, field.PostingValue, quote)
}

func salaryMissing(p domain.ReviewPosting) bool { return p.SalaryMin == nil || p.SalaryMax == nil }

// verifyEvidence keeps a quote only when it is in the posting. A violation without a quote becomes a warning,
// unless the finding is that something is missing and the backend sees that it is.
func verifyEvidence(check *domain.PolicyCheck, quote string, p domain.ReviewPosting, in moderationInput) {
	if !isFinding(check.Status) {
		return
	}
	// The prompt's own placeholders are not text of the posting: quoting one is pointing at what is missing.
	if folded := foldQuote(quote); strings.Contains(folded, foldQuote(moderationMissing)) || strings.Contains(folded, foldQuote(moderationNotProvided)) {
		quote = ""
	}
	if found, ok := findQuote(quote, in.quotable); ok {
		check.Evidence = found
		return
	}
	if check.Status == domain.CheckViolation && (strings.TrimSpace(quote) != "" || !confirmedMissing(check.RuleID, p)) {
		check.Status = domain.CheckWarning
	}
}

func confirmedMissing(ruleID string, p domain.ReviewPosting) bool {
	switch ruleID {
	case "JP-08":
		return salaryMissing(p)
	case "JP-13":
		return slices.ContainsFunc(p.Questions, func(q domain.ReviewQuestion) bool { return textOf(q.ExpectedAnswer) == "" })
	}
	return false
}

// findQuote returns the quote, ready to show, when one of the folded texts holds it. The quote is then the
// posting's own text, which the page shows anyway, so it is not sanitized like model text: the Administrator has
// to see the link a JP-10 finding is about. It must be rendered as plain text.
func findQuote(quote string, folded []string) (string, bool) {
	quote = strings.TrimSpace(textsafe.Clean(quote))
	// Models like to wrap a quote in quotation marks or to end it with dots.
	for _, wrapping := range []string{"", `"'“”‘’«»` + "` ", `"'“”‘’«».` + "` "} {
		candidate := strings.Trim(quote, wrapping)
		if utf8.RuneCountInString(candidate) < 2 {
			return "", false
		}
		needle := foldQuote(candidate)
		if slices.ContainsFunc(folded, func(text string) bool { return strings.Contains(text, needle) }) {
			shown := strings.TrimSpace(textsafe.Truncate(candidate, moderationMaxEvidenceRunes))
			return shown, shown != ""
		}
	}
	return "", false
}

var quoteFolder = strings.NewReplacer(
	"“", `"`, "”", `"`, "„", `"`, "«", `"`, "»", `"`, "‘", `"`, "’", `"`, "‚", `"`, "'", `"`, "`", `"`, "′", `"`,
	// Some models write typographic hyphens where the text has a plain one.
	"‐", "-", "‑", "-", "‒", "-", "–", "-", "—", "-", "−", "-")

// foldQuote makes a text and a quote of it comparable: whitespace, case, quotation marks and dashes are alike.
func foldQuote(text string) string {
	return strings.Join(strings.Fields(quoteFolder.Replace(strings.ToLower(textsafe.Clean(text)))), " ")
}

// raiseForMismatches makes sure that a difference shown in the field comparison also shows at its rule.
func raiseForMismatches(check *domain.PolicyCheck, fields []comparedField, in moderationInput, text moderationTexts) {
	var suggestions []string
	evidence := ""
	for _, field := range fields {
		if field.Result != domain.CompareMismatch || !slices.Contains(ruleFields[check.RuleID], field.Field) {
			continue
		}
		if field.PostingValue == "" {
			suggestions = append(suggestions, fmt.Sprintf(text.notOnPosting, field.JDValue))
		} else {
			suggestions = append(suggestions, fmt.Sprintf(text.mismatch, field.PostingValue, field.JDValue))
		}
		if evidence == "" {
			evidence, _ = findQuote(field.JDValue, []string{in.jd})
		}
	}
	if len(suggestions) == 0 || check.Status == domain.CheckViolation {
		return
	}
	if check.Status != domain.CheckWarning {
		check.Status, check.Evidence, check.Suggestion = domain.CheckWarning, "", ""
	}
	if check.Evidence == "" {
		check.Evidence = evidence
	}
	if check.Suggestion == "" {
		check.Suggestion = textsafe.Truncate(strings.Join(suggestions, " "), moderationMaxSuggestionRunes)
	}
}

// raiseForMissing reports what the backend can see is missing, whatever the model answered.
func raiseForMissing(check *domain.PolicyCheck, p domain.ReviewPosting, text moderationTexts) {
	if !confirmedMissing(check.RuleID, p) || check.Status == domain.CheckViolation {
		return
	}
	check.Status, check.Evidence = domain.CheckViolation, ""
	check.Suggestion = text.salaryMissing
	if check.RuleID == "JP-13" {
		check.Suggestion = text.answerMissing
	}
}

// limitToQuestionsRead keeps the question rules honest. When the prompt had no room for every question, a pass
// only covers those that were read, so it becomes a warning that says so; a finding stands as it is. A posting
// without questions has nothing to judge these rules on.
func limitToQuestionsRead(check *domain.PolicyCheck, p domain.ReviewPosting, in moderationInput, text moderationTexts) {
	if !slices.Contains(questionRules, check.RuleID) {
		return
	}
	switch {
	case len(p.Questions) == 0:
		check.Status, check.Evidence, check.Suggestion = domain.CheckInsufficientData, "", ""
	case in.questionsRead == 0:
		check.Status, check.Evidence, check.Suggestion = domain.CheckUnchecked, "", ""
	case in.questionsRead < len(p.Questions) && check.Status == domain.CheckPass:
		check.Status = domain.CheckWarning
		check.Suggestion = fmt.Sprintf(text.questionsRead, in.questionsRead, len(p.Questions))
	}
}

// recommend computes the recommendation. Only a violation of a rule that blocks or must be fixed recommends a
// rejection, and only a review in which everything was read, checked and found in order recommends approval.
func recommend(checks []domain.PolicyCheck, fields []domain.FieldComparison, jdNotFullyRead bool) string {
	review := jdNotFullyRead
	for _, check := range checks {
		if check.Status == domain.CheckViolation && check.Severity != string(postingpolicy.SeverityAdvice) {
			return domain.RecommendReject
		}
		review = review || check.Status != domain.CheckPass
	}
	for _, field := range fields {
		review = review || field.Result == domain.CompareUnchecked
	}
	if review {
		return domain.RecommendReview
	}
	return domain.RecommendApprove
}
