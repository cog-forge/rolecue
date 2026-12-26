import { postingPolicy } from "@/lib/posting-policy/posting-policy";
import type {
  AIReviewSummary,
  FieldComparison,
  PolicyCheck,
} from "@/features/admin/moderation/schemas/moderation-schema";

const comparedFields = [
  "title",
  "seniority_level",
  "salary",
  "location",
  "employment_type",
  "company",
];

// An AI review as the API returns it: every rule passes and every field matches, except those given here.
export function aiReview({
  checks = {},
  fields = {},
  ...rest
}: {
  checks?: Record<string, Partial<PolicyCheck>>;
  fields?: Record<string, Partial<FieldComparison>>;
} & Partial<AIReviewSummary> = {}): AIReviewSummary {
  return {
    recommendation: "needs_review",
    summary: "The posting needs a second look.",
    language: "en",
    policy_version: "1.0",
    policy_checks: postingPolicy.rules.map((rule) => ({
      rule_id: rule.id,
      severity: rule.severity,
      status: "pass",
      evidence: "",
      suggestion: "",
      ...checks[rule.id],
    })),
    field_comparison: comparedFields.map((field) => ({
      field,
      posting_value: "Same",
      jd_value: "Same",
      result: "match",
      ...fields[field],
    })),
    jd_truncated: false,
    created_at: "2026-12-25T08:00:00Z",
    ...rest,
  };
}
