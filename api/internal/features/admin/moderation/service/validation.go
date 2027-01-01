package service

import (
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"strings"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func invalid(message string) error { return apperror.New(apperror.CodeValidation, message) }

func validateFilter(f domain.ListFilter) error {
	if f.Status != nil && !f.Status.Valid() {
		return invalid("invalid status filter")
	}
	if f.Limit < 1 || f.Limit > 100 || f.Offset < 0 {
		return invalid("invalid pagination parameters")
	}
	if f.From != nil && f.To != nil && !f.From.Before(*f.To) {
		return invalid("from must be earlier than to")
	}
	return nil
}

// normalizeRejection validates the reason and the policy rules of a rejection. When both are refused the error
// names both, so the form can show them together.
func normalizeRejection(reason string, ruleIDs []string) (string, []string, error) {
	reason, reasonErr := normalizeReason(reason)
	ruleIDs, rulesErr := normalizeRuleIDs(ruleIDs)
	switch {
	case reasonErr != nil && rulesErr != nil:
		issues := append(apperror.FieldsOf(reasonErr), apperror.FieldsOf(rulesErr)...)
		return "", nil, apperror.Invalid("reject_reason and rule_ids are not valid", issues...)
	case reasonErr != nil:
		return "", nil, reasonErr
	case rulesErr != nil:
		return "", nil, rulesErr
	}
	return reason, ruleIDs, nil
}

// normalizeRuleIDs returns the cited rules without duplicates, in policy order.
func normalizeRuleIDs(ids []string) ([]string, error) {
	if len(ids) == 0 {
		return nil, apperror.Invalid("rule_ids must name at least one rule of the Job Posting Policy",
			apperror.Field("rule_ids", apperror.ReasonRequired))
	}
	rules, ok := postingpolicy.NormalizeIDs(ids)
	if !ok {
		return nil, apperror.Invalid("rule_ids must hold only rules of the Job Posting Policy, such as JP-08",
			apperror.Field("rule_ids", apperror.ReasonInvalid))
	}
	return rules, nil
}

// normalizeReason validates the reject reason the Recruiter will read.
func normalizeReason(reason string) (string, error) {
	reason = strings.TrimSpace(reason)
	if !utf8.ValidString(reason) {
		return "", apperror.Invalid("reject_reason must be valid UTF-8", apperror.Field("reject_reason", apperror.ReasonInvalid))
	}
	// PostgreSQL text cannot store NUL; reject it here instead of failing later with a 500.
	if strings.ContainsRune(reason, 0) {
		return "", apperror.Invalid("reject_reason must not contain null characters", apperror.Field("reject_reason", apperror.ReasonInvalid))
	}
	const message = "reject_reason must contain 1 to 1000 characters"
	if reason == "" {
		return "", apperror.Invalid(message, apperror.Field("reject_reason", apperror.ReasonRequired))
	}
	if !textsafe.Meaningful(reason, textsafe.MinReasonRunes) {
		return "", apperror.Invalid("reject_reason is too short to act on", apperror.Field("reject_reason", apperror.ReasonTooShort))
	}
	if utf8.RuneCountInString(reason) > domain.MaxRejectReasonRunes {
		return "", apperror.Invalid(message, apperror.TooLong("reject_reason", domain.MaxRejectReasonRunes))
	}
	return reason, nil
}
