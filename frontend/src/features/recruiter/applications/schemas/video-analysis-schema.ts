import { z } from "zod";

// GET/POST .../video-analysis. The analysis is what a model reported about the recording the Recruiter asked
// it to look at: a summary and observable events with their time in the video. They are observations to
// review, never a verdict, and the Candidate never sees them.
export const videoEventTypes = [
  "PHONE_USAGE",
  "DOCUMENT_USAGE",
  "PARTICIPANT_ABSENT",
  "EXTERNAL_INTERACTION",
  "CAMERA_OBSTRUCTED",
  "LOOKING_AWAY",
  "OTHER",
] as const;
export type VideoEventType = (typeof videoEventTypes)[number];

export const videoAnalysisEventSchema = z.object({
  type: z.enum(videoEventTypes),
  // Milliseconds from the start of the recording; null when the model could not tell.
  start_ms: z.number().int().nonnegative().nullable(),
  end_ms: z.number().int().nonnegative().nullable(),
  description: z.string(),
  evidence: z.string(),
});
export type VideoAnalysisEvent = z.infer<typeof videoAnalysisEventSchema>;

export const videoAnalysisSchema = z.object({
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  attempts: z.number().int().positive(),
  max_attempts: z.number().int().positive(),
  summary: z.string().nullable(),
  events: z.array(videoAnalysisEventSchema),
  failure_reason: z.enum(["recording", "provider", "timeout"]).nullable(),
  requested_at: z.iso.datetime({ offset: true }),
  finished_at: z.iso.datetime({ offset: true }).nullable(),
});
export type VideoAnalysis = z.infer<typeof videoAnalysisSchema>;

// available is false when the server has no analyzer; the panel is then not shown.
export const videoAnalysisStateSchema = z.object({
  available: z.boolean(),
  analysis: videoAnalysisSchema.nullable(),
});
export type VideoAnalysisState = z.infer<typeof videoAnalysisStateSchema>;

export const videoAnalysisStateEnvelopeSchema = z.object({
  success: z.literal(true),
  data: videoAnalysisStateSchema,
});

export const videoAnalysisEnvelopeSchema = z.object({
  success: z.literal(true),
  data: videoAnalysisSchema,
});
