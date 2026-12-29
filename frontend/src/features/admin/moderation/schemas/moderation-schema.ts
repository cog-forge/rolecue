import type { useTranslations } from "next-intl";
import { z } from "zod";
import { coverageSchema } from "@/lib/api/coverage-schema";
import { salaryCurrencySchema } from "@/lib/salary/currency";

// Mirrors api/internal/features/admin/moderation/domain (snake_case JSON).
export const postingStatuses = [
  "pending",
  "open",
  "intake_closed",
  "closed",
  "rejected",
] as const;
export const postingStatusSchema = z.enum(postingStatuses);
export type PostingStatus = z.infer<typeof postingStatusSchema>;

const recruiterSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
});
const namedRefSchema = z
  .object({ id: z.uuid(), name: z.string().nullable() })
  .nullable();

const postingSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: postingStatusSchema,
  recruiter: recruiterSchema,
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }).optional(),
  submission_count: z.number().int().nonnegative().optional(),
  last_reject_reason: z.string().nullable().optional(),
  is_resubmission: z.boolean().optional(),
});

export const postingPageEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(postingSummarySchema),
    pagination: z.object({
      limit: z.number().int(),
      offset: z.number().int(),
      total: z.number().int(),
    }),
  }),
});
export type PostingPage = z.infer<typeof postingPageEnvelopeSchema>["data"];
export type PostingSummary = PostingPage["items"][number];

export const reviewQuestionSchema = z.object({
  id: z.uuid(),
  content: z.string(),
  expected_answer: z.string().nullable().optional(),
  rubric_id: z.uuid().nullable().optional(),
  rubric_name: z.string().nullable().optional(),
  grading_incomplete: z.boolean().optional(),
  admin_comment: z.string().nullable().optional(),
});
export type ReviewQuestion = z.infer<typeof reviewQuestionSchema>;

export const questionCommentEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    question_id: z.uuid(),
    admin_comment: z.string().nullable(),
  }),
});

// One Job Posting Policy rule in an AI review. A value this build does not know falls back to the neutral
// one, never to a pass, so a newer API cannot break the screen or hide a problem.
export const policyCheckSchema = z.object({
  rule_id: z.string(),
  severity: z.enum(["block", "must_fix", "advice"]).nullable().catch(null),
  status: z
    .enum(["pass", "warning", "violation", "insufficient_data", "unchecked"])
    .catch("unchecked"),
  // The posting's own words, copied as they are, or empty: a missing salary has nothing to quote.
  evidence: z.string(),
  suggestion: z.string(),
});
export type PolicyCheck = z.infer<typeof policyCheckSchema>;

export const fieldComparisonSchema = z.object({
  field: z.string(),
  posting_value: z.string(),
  jd_value: z.string(),
  result: z
    .enum(["match", "mismatch", "not_in_jd", "different_currency", "unchecked"])
    .catch("unchecked"),
});
export type FieldComparison = z.infer<typeof fieldComparisonSchema>;

// The verdict on one thing the Recruiter created: a requirement, the note, a question or its reference answer.
export const itemCheckSchema = z.object({
  kind: z.enum(["requirement", "refinement_note", "question", "answer"]),
  label: z.string().optional(),
  number: z.number().int().optional(),
  question_id: z.uuid().optional(),
  verdict: z
    .enum([
      "supported",
      "not_in_jd",
      "contradicts_jd",
      "breaks_policy",
      "unclear",
      "unchecked",
    ])
    .catch("unchecked"),
  rule_id: z.string().optional(),
  quote: z.string().optional(),
  jd_quote: z.string().optional(),
  reason: z.string().optional(),
});
export type ItemCheck = z.infer<typeof itemCheckSchema>;

// The backend computes the recommendation from the rule results. It only advises: the Admin decides.
export const aiReviewSummarySchema = z.object({
  recommendation: z
    .enum(["approve_recommended", "needs_review", "reject_recommended"])
    .catch("needs_review"),
  summary: z.string(),
  // The interface language the summary and the suggestions were written in.
  language: z.string(),
  policy_version: z.string(),
  policy_checks: z.array(policyCheckSchema),
  field_comparison: z.array(fieldComparisonSchema),
  jd_truncated: z.boolean(),
  // Absent on a review stored before the item-by-item pass existed.
  item_checks: z.array(itemCheckSchema).optional(),
  missing_requirements: z.array(z.string()).optional(),
  created_at: z.iso.datetime({ offset: true }),
});
export type AIReviewSummary = z.infer<typeof aiReviewSummarySchema>;

export const aiReviewSummaryEnvelopeSchema = z.object({
  success: z.literal(true),
  data: aiReviewSummarySchema,
});

export const reviewPostingEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.uuid(),
    title: z.string(),
    status: postingStatusSchema,
    reject_reason: z.string().nullable(),
    last_reject_reason: z.string().nullable().optional(),
    // The policy rules of the active rejection, and those of the latest one, kept after a resubmission.
    reject_rule_ids: z.array(z.string()).optional(),
    last_reject_rule_ids: z.array(z.string()).optional(),
    // The Recruiter's agreement to the policy at the last submission; null for older postings.
    policy_accepted_version: z.string().nullable().optional(),
    policy_accepted_at: z.iso.datetime({ offset: true }).nullable().optional(),
    submission_count: z.number().int().nonnegative().optional(),
    is_resubmission: z.boolean().optional(),
    company_name: z.string().nullable().optional(),
    company_website: z.string().nullable().optional(),
    seniority_level: z.string().optional(),
    refinement_note: z.string().optional(),
    requirements: z
      .array(
        z.object({
          name: z.string(),
          target: z.string(),
          type: z.enum(["required", "preferred"]),
        }),
      )
      .optional(),
    weights_configured: z.boolean().optional(),
    evaluation: z
      .object({
        configured: z.boolean(),
        using_defaults: z.boolean(),
        total: z.number(),
        weights: z.array(
          z.object({
            metric_id: z.uuid(),
            name: z.string(),
            percentage: z.number(),
          }),
        ),
      })
      .nullable()
      .optional(),
    recruiter: recruiterSchema,
    location: z.string().nullable(),
    employment_type: z.string().nullable(),
    salary_min: z.number().int().nullable(),
    salary_max: z.number().int().nullable(),
    salary_currency: salaryCurrencySchema,
    interview_slot: z.number().int().nullable(),
    interview_duration: z.number().int().nullable(),
    interview_window_hours: z.number().int().default(24),
    // The Recruiter's early stop: null is the default run (3), -1 is off.
    early_stop_run: z.number().int().nullable().optional(),
    required_avatar: namedRefSchema,
    required_voice: namedRefSchema,
    created_at: z.iso.datetime({ offset: true }),
    // A storage key for postings created in the app, or a full URL for older rows.
    content_path: z.string(),
    // A short-lived link to the JD PDF; null when the posting has no stored PDF.
    document_url: z.url({ protocol: /^https?$/ }).nullable(),
    document_expires_at: z.iso.datetime({ offset: true }).nullable(),
    // The JD text; null when content_path is a URL or the stored JD is missing.
    raw_text: z.string().nullable(),
    review_submitted: z.boolean(),
    core_question_count: z.number().int().nonnegative(),
    // Questions without an active rubric and a valid expected answer; approval is refused while any remain.
    grading_incomplete_count: z.number().int().nonnegative().optional(),
    questions: z.array(reviewQuestionSchema).optional(),
    // Whether the bank measures every metric the posting is scored on (KAN-377). Approval is refused while it
    // does not, so the Admin sees the reason before deciding.
    coverage: coverageSchema.nullable().optional(),
    // The latest AI review of this submission. One that cannot be read counts as none: it only advises, so
    // it must not keep the Admin from the posting.
    ai_review: aiReviewSummarySchema.nullable().catch(null),
  }),
});
export type ReviewPosting = z.infer<typeof reviewPostingEnvelopeSchema>["data"];

// Translator for the reject-form messages (`admin.moderation.validation`).
export type RejectValidation = ReturnType<
  typeof useTranslations<"admin.moderation.validation">
>;

// The reject form as the Admin left it. Null means "not touched": the value then comes from the AI review.
export type RejectDraft = {
  rule_ids: string[] | null;
  reject_reason: string | null;
};
export type RejectValues = { rule_ids: string[]; reject_reason: string };

// Same rules as the Go service: at least one policy rule, and a reason that is trimmed, 1-1000 Unicode code
// points, no NUL. `fill` completes an untouched draft, so what is checked and sent is what the form shows.
export const MAX_REJECT_REASON = 1000;
const codePoints = (value: string) => Array.from(value).length;
export function createRejectFormSchema(
  t: RejectValidation,
  fill: (draft: RejectDraft) => RejectValues,
) {
  return z
    .object({
      rule_ids: z.array(z.string()).nullable(),
      reject_reason: z.string().nullable(),
    })
    .transform(fill)
    .pipe(
      z.object({
        rule_ids: z.array(z.string()).min(1, t("rulesRequired")),
        reject_reason: z.string().superRefine((value, ctx) => {
          const reason = value.trim();
          if (!reason)
            ctx.addIssue({ code: "custom", message: t("reasonRequired") });
          else if (codePoints(reason) > MAX_REJECT_REASON)
            ctx.addIssue({
              code: "custom",
              message: t("reasonTooLong", { max: MAX_REJECT_REASON }),
            });
          else if (reason.includes("\u0000"))
            ctx.addIssue({ code: "custom", message: t("reasonInvalid") });
        }),
      }),
    );
}
export function rejectReasonLength(value: string) {
  return codePoints(value.trim());
}
