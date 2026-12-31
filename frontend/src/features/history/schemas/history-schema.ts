import { z } from "zod";
import {
  reportStatusSchema,
  reportTypeSchema,
} from "@/features/report/schemas/report-schema";

// Mirrors GET /interviews (KAN-64, snake_case). It never carries questions, turns, feedback text
// or record fields.
export const HISTORY_PAGE_SIZE = 20;
export const PRACTICE_ROLES_PAGE_SIZE = 10;

export const historyEvaluationStatusSchema = z.enum([
  "pending",
  "completed",
  "failed",
]);

export const historyItemSchema = z.object({
  id: z.uuid(),
  type: reportTypeSchema,
  started_at: z.iso.datetime({ offset: true }),
  completed_at: z.iso.datetime({ offset: true }).nullable(),
  end_reason: z
    .enum(["completed", "left", "abandoned", "timed_out", "stopped_early"])
    .nullish()
    .catch(null)
    .transform((value) => value ?? null),
  evaluation_status: historyEvaluationStatusSchema,
  status: reportStatusSchema,
  // The weighted overall with two decimals; null for recruitment, before evaluation and when withheld.
  score: z.number().min(0).max(100).nullable(),
  score_outcome: z
    .enum(["complete", "partial", "withheld"])
    .nullish()
    .transform((value) => value ?? null),
  role_profile_title: z.string().nullable(),
  job_posting_title: z.string().nullable(),
  application_id: z.uuid().nullable(),
});
export type HistoryItem = z.infer<typeof historyItemSchema>;

export const historyPageEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(historyItemSchema),
    total: z.number().int().min(0),
    page: z.number().int().min(1),
    page_size: z.number().int().min(1),
  }),
});
export type HistoryPage = z.infer<typeof historyPageEnvelopeSchema>["data"];

// Mirrors GET /interviews/practice-roles: the practice sessions summed up per Role Profile.
export const practiceRoleSchema = z.object({
  role_profile_id: z.uuid(),
  title: z.string(),
  seniority_level: z.string().nullable(),
  session_count: z.number().int().min(1),
  last_started_at: z.iso.datetime({ offset: true }),
  best_score: z.number().min(0).max(100).nullable(),
  // The score of the newest session; null when that session has none.
  latest_score: z.number().min(0).max(100).nullable(),
});
export type PracticeRole = z.infer<typeof practiceRoleSchema>;

export const practiceRolePageEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(practiceRoleSchema),
    total: z.number().int().min(0),
    session_total: z.number().int().min(0),
    page: z.number().int().min(1),
    page_size: z.number().int().min(1),
  }),
});
