import { z } from "zod";
import { boardRequirementSchema } from "@/features/job-board/schemas/job-board-schema";

// Mirrors the Go Candidate Application contract (KAN-112, snake_case). It never carries the CV
// storage key, transcript, audio or video.
export const candidateApplicationStatuses = [
  "pending",
  "interview_eligible",
  "interviewed",
  "approved",
  "rejected",
  "withdrawn",
] as const;
export const candidateApplicationStatusSchema = z.enum(
  candidateApplicationStatuses,
);
export type CandidateApplicationStatus = z.infer<
  typeof candidateApplicationStatusSchema
>;

export const candidateApplicationSchema = z.object({
  id: z.uuid(),
  job_posting_id: z.uuid(),
  job_posting_title: z.string(),
  company_name: z.string().nullable().optional(),
  job_posting_location: z.string().nullable().optional(),
  status: candidateApplicationStatusSchema,
  reject_reason: z.string().nullable(),
  // The posting's published content; only the single-Application read carries it.
  posting: z
    .object({
      interview_duration: z.number().int().nullable(),
      question_count: z.number().int().min(0).default(0),
      interview_window_hours: z.number().int().default(24),
      raw_text: z.string(),
      requirements: z.array(boardRequirementSchema),
    })
    .nullish(),
  // A short-lived link to the CV that was sent; only the single-Application read carries it.
  cv: z
    .object({
      url: z.url({ protocol: /^https?$/ }),
      expires_at: z.iso.datetime({ offset: true }),
    })
    .nullish(),
  interview_deadline: z.iso.datetime({ offset: true }).nullable(),
  can_start_interview: z.boolean(),
  blocker: z
    .enum([
      "deadline_expired",
      "awaiting_cv_review",
      "awaiting_final_decision",
      "application_decided",
      "posting_unavailable",
      "not_eligible",
    ])
    .nullable()
    .optional(),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }).optional(),
  // The Candidate's own interview of this Application: status only, never score, transcript or
  // recording (KAN-114).
  interview: z
    .object({
      id: z.uuid(),
      completed_at: z.iso.datetime({ offset: true }).nullable(),
      status: z.enum(["in_progress", "pending", "completed", "failed"]),
      // How it ended; null while it runs. An unknown future reason reads as null.
      end_reason: z
        .enum(["completed", "left", "abandoned", "timed_out", "stopped_early"])
        .nullish()
        .catch(null)
        .transform((value) => value ?? null),
    })
    .nullable()
    .optional(),
});
export type CandidateApplication = z.infer<typeof candidateApplicationSchema>;

export const candidateApplicationPageEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(candidateApplicationSchema),
    total: z.number().int(),
    page: z.number().int(),
    page_size: z.number().int(),
  }),
});
export type CandidateApplicationPage = z.infer<
  typeof candidateApplicationPageEnvelopeSchema
>["data"];

export const candidateApplicationEnvelopeSchema = z.object({
  success: z.literal(true),
  data: candidateApplicationSchema,
});

// Response of POST /job-board/:id/applications (201).
export const createdApplicationSchema = z.object({
  id: z.uuid(),
  job_posting_id: z.uuid(),
  status: candidateApplicationStatusSchema,
  created_at: z.iso.datetime({ offset: true }),
  // The file did not read like a CV; the application was sent all the same.
});
export type CreatedApplication = z.infer<typeof createdApplicationSchema>;

export const createdApplicationEnvelopeSchema = z.object({
  success: z.literal(true),
  data: createdApplicationSchema,
});

// Mirrors the backend limits for the CV: one PDF, at most 5 MB (same as the JD PDF).
export const CV_MAX_BYTES = 5 * 1024 * 1024;
export const CV_FILE_TYPES = "application/pdf,.pdf";

export const APPLICATION_PAGE_SIZE = 20;
