import source from "./posting-policy.json";

// The Job Posting Policy: the numbered rules every posting is reviewed against. The JSON is a copy of
// api/internal/pkg/postingpolicy/posting-policy.json, which the API and the AI review read; a Go test keeps
// the two identical.
export type PolicySeverity = "block" | "must_fix" | "advice";
export type PolicyText = { en: string; vi: string };
export type PolicyRule = {
  id: string;
  severity: PolicySeverity;
  title: PolicyText;
  body: PolicyText;
  exception: PolicyText | null;
};

export const postingPolicy = source as {
  version: string;
  effective_date: string;
  rules: PolicyRule[];
};

const rulesById = new Map(postingPolicy.rules.map((rule) => [rule.id, rule]));

/** The rule with this ID, or undefined for one this build does not know. */
export const findPolicyRule = (id: string) => rulesById.get(id);

/** The text in the interface language. */
export const policyText = (text: PolicyText, locale: string) =>
  locale === "vi" ? text.vi : text.en;

/** The anchor of a rule on the public policy page. */
export const policyRuleAnchor = (id: string) => id.toLowerCase();
