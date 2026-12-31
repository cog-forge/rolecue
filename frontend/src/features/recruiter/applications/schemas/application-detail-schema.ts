import { z } from "zod";
import type { useTranslations } from "next-intl";
import {
  applicationSchema,
  applicationStatusSchema,
} from "./application-schema";

export const interviewStatusSchema = z.enum([
  "in_progress",
  "pending",
  "completed",
  "failed",
]);
export type InterviewStatus = z.infer<typeof interviewStatusSchema>;

export const recordStatusSchema = z.enum([
  "none",
  "uploading",
  "processing",
  "ready",
  "failed",
  "deleted",
]);
export type RecordStatus = z.infer<typeof recordStatusSchema>;

// The Candidate's interview as the recruiter sees it in the detail: a summary only. The transcript,
// evaluation and record key are fetched on demand from their own endpoints.
export const applicationInterviewSchema = z.object({
  id: z.uuid(),
  started_at: z.iso.datetime({ offset: true }),
  completed_at: z.iso.datetime({ offset: true }).nullable(),
  status: interviewStatusSchema,
  // The weighted overall with two decimals; null until evaluated and when withheld (score_outcome).
  score: z.number().min(0).max(100).nullable(),
  score_outcome: z
    .enum(["complete", "partial", "withheld"])
    .nullish()
    .transform((value) => value ?? null),
  record_status: recordStatusSchema,
  // How the interview ended (KAN-215): completed, left early, abandoned when inactive, or timed_out when
  // the posting's interview time limit ran out. Null while
  // it runs and for interviews ended before it was recorded.
  end_reason: z
    .enum(["completed", "left", "abandoned", "timed_out", "stopped_early"])
    .nullish()
    .transform((value) => value ?? null),
});
export type ApplicationInterview = z.infer<typeof applicationInterviewSchema>;

// The final decision gate: opens_at is the latest interview deadline of the posting's Applications.
export const finalReviewSchema = z.object({
  opens_at: z.iso.datetime({ offset: true }).nullable(),
  can_decide: z.boolean(),
});
export type FinalReview = z.infer<typeof finalReviewSchema>;

// Mirrors the Go Application Detail contract (KTD6, snake_case): the list item plus the posting
// block and a short-lived CV link. The CV storage key never leaves the API. interview and
// final_review are optional so a detail without them (older responses) still parses.
export const applicationDetailSchema = applicationSchema.extend({
  job_posting: z.object({
    id: z.uuid(),
    title: z.string(),
    status: z.string(),
    interview_slot: z.number().int().nullable(),
    cv_approvals: z.number().int(),
    interview_window_hours: z.number().int().default(24),
  }),
  cv: z
    .object({
      url: z.url({ protocol: /^https?$/ }),
      expires_at: z.iso.datetime({ offset: true }),
    })
    .nullable(),
  interview: applicationInterviewSchema.nullable().optional(),
  final_review: finalReviewSchema.nullable().optional(),
});
export type ApplicationDetail = z.infer<typeof applicationDetailSchema>;

export const applicationDetailEnvelopeSchema = z.object({
  success: z.literal(true),
  data: applicationDetailSchema,
});

// Response of approve-cv and reject-cv: the Application's new state plus its posting's status.
export const screeningSchema = z.object({
  id: z.uuid(),
  job_posting_id: z.uuid(),
  status: applicationStatusSchema,
  interview_deadline: z.iso.datetime({ offset: true }).nullable(),
  reject_reason: z.string().nullable(),
  updated_at: z.iso.datetime({ offset: true }),
  job_posting_status: z.string(),
});
export type Screening = z.infer<typeof screeningSchema>;

export const screeningEnvelopeSchema = z.object({
  success: z.literal(true),
  data: screeningSchema,
});

// The reject reason is optional and capped at 500 characters, counted after trimming.
export const MAX_SCREENING_REASON = 500;

export type RejectTranslator = ReturnType<
  typeof useTranslations<"recruiter.applications.reject">
>;

// `t` is the reject dialog's catalog (recruiter.applications.reject).
export function createScreeningRejectSchema(
  t: RejectTranslator,
  required = false,
) {
  return z.object({
    reject_reason: z
      .string()
      .refine((value) => !required || value.trim() !== "", t("reasonRequired"))
      .refine(
        (value) => Array.from(value.trim()).length <= MAX_SCREENING_REASON,
        t("reasonTooLong", { max: MAX_SCREENING_REASON }),
      ),
  });
}
export type ScreeningRejectValues = z.infer<
  ReturnType<typeof createScreeningRejectSchema>
>;
