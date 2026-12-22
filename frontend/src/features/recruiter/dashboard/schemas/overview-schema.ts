import { z } from "zod";

// A reporting period is a from-to range of calendar days (inclusive), not a fixed 7/30/90 choice.
export const MAX_RANGE_DAYS = 365;
export const defaultRangeDays = 30;
export type OverviewRange = { from: string; to: string };

const count = z.number().int().nonnegative();
const windowSchema = z.object({
  days: z.number().int().positive(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});

// Mirrors domain.RecruiterOverview. Counts and titles only: no candidate names, CVs or answers. The ids
// stay for links and are never shown.
export const recruiterOverviewSchema = z.object({
  generated_at: z.iso.datetime({ offset: true }),
  window: windowSchema,
  previous_window: windowSchema,
  applications: z.object({
    pending: count,
    interview_eligible: count,
    interviewed: count,
    approved: count,
    rejected: count,
    received_in_window: count,
    received_in_previous_window: count,
  }),
  interviews: z.object({
    completed_in_window: count,
    completed_in_previous_window: count,
    average_score: z.number().nullable(),
    previous_average_score: z.number().nullable(),
  }),
  postings: z.object({
    total: count,
    open: count,
    intake_closed: count,
  }),
  activity: z.object({
    bucket_days: z.number().int().positive(),
    buckets: z.array(
      z.object({
        applications: count,
        interviews: count,
        previous_applications: count,
        previous_interviews: count,
      }),
    ),
  }),
  top_postings: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      applications: count,
      previous_applications: count,
    }),
  ),
});

export type RecruiterOverview = z.infer<typeof recruiterOverviewSchema>;
