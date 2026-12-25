import {
  findPolicyRule,
  postingPolicy,
} from "@/lib/posting-policy/posting-policy";
import {
  MAX_REJECT_REASON,
  type AIReviewSummary,
  type PolicyCheck,
  type RejectDraft,
  type RejectValues,
} from "../schemas/moderation-schema";

// What needs the Admin's eyes first.
const problemOrder = [
  "violation",
  "warning",
  "insufficient_data",
  "unchecked",
] as const satisfies readonly PolicyCheck["status"][];

// The rules that did not pass, the most serious result first and in policy order within a result.
export const problemChecks = (review: AIReviewSummary) =>
  problemOrder.flatMap((status) =>
    review.policy_checks.filter((check) => check.status === status),
  );

export const inPolicyOrder = (ruleIds: readonly string[]) =>
  postingPolicy.rules
    .map((rule) => rule.id)
    .filter((id) => ruleIds.includes(id));

// The rules the reject dialog starts with: the violations that are worth a rejection. A rule this build does
// not know has no checkbox, so it is left out.
export const suggestedRuleIds = (review: AIReviewSummary | null) =>
  (review?.policy_checks ?? [])
    .filter(
      (check) =>
        check.status === "violation" &&
        (check.severity === "block" || check.severity === "must_fix") &&
        findPolicyRule(check.rule_id) !== undefined,
    )
    .map((check) => check.rule_id);

// The AI's suggestions for these rules as a reason, one line per rule: "JP-08: Add the salary range."
export function suggestedReason(
  review: AIReviewSummary | null,
  ruleIds: readonly string[],
) {
  const text = (review?.policy_checks ?? [])
    .filter((check) => ruleIds.includes(check.rule_id))
    .map((check) => ({
      id: check.rule_id,
      suggestion: check.suggestion.replace(/\s+/g, " ").trim(),
    }))
    .filter(({ suggestion }) => suggestion !== "")
    .map(({ id, suggestion }) => `${id}: ${suggestion}`)
    .join("\n");
  return Array.from(text).slice(0, MAX_REJECT_REASON).join("");
}

// What the reject form shows and sends. A control the Admin has not touched follows the AI review, and the
// reason follows the chosen rules; one the Admin has changed, even to empty, stays as they left it.
export function rejectValues(
  draft: RejectDraft,
  review: AIReviewSummary | null,
): RejectValues {
  const rule_ids = draft.rule_ids ?? suggestedRuleIds(review);
  return {
    rule_ids,
    reject_reason: draft.reject_reason ?? suggestedReason(review, rule_ids),
  };
}
