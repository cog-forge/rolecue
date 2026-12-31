// A stored AI review: no summary box, and a verdict for every item the Recruiter wrote.
import base from "./admin-posting-review.mjs";
import { postingId } from "./_admin-posting.mjs";
const review = {
  recommendation: "needs_review",
  language: "en",
  policy_version: "1.0",
  jd_truncated: false,
  created_at: "2026-12-29T08:00:00+07:00",
  summary:
    "Two questions are off topic and one requirement is not in the job description.",
  policy_checks: [
    {
      rule_id: "JP-10",
      severity: "must_fix",
      status: "warning",
      evidence: "",
      suggestion: "Ask about the work in the job description.",
    },
  ],
  field_comparison: [],
  item_checks: [
    { kind: "requirement", label: "Java", verdict: "supported" },
    {
      kind: "requirement",
      label: "Photoshop",
      verdict: "not_in_jd",
      reason: "The job description never mentions design work.",
    },
    {
      kind: "refinement_note",
      verdict: "unclear",
      quote: "asdf qwer",
      reason: "The note is random characters.",
    },
    {
      kind: "question",
      number: 1,
      label: "What does a database index do?",
      verdict: "supported",
    },
    {
      kind: "question",
      number: 2,
      label: "What is your marital status?",
      verdict: "breaks_policy",
      rule_id: "JP-11",
      quote: "marital status",
      reason: "Asks for private information.",
    },
    {
      kind: "question",
      number: 3,
      label: "How do you bake sourdough bread?",
      verdict: "not_in_jd",
      reason: "Unrelated to a backend role.",
    },
  ],
  missing_requirements: ["Writing unit tests", "PostgreSQL queries"],
};
export default {
  ...base,
  name: "d1229-020-ai-review-items",
  viewport: { width: 1280, height: 1800 },
  wait: 6000,
  api(u, m, b) {
    const data = base.api(u, m, b);
    if (u.pathname === `/admin/job-postings/${postingId}`)
      return { ...data, ai_review: review };
    return data;
  },
  selector: "[aria-labelledby=ai-review-heading]",
};
