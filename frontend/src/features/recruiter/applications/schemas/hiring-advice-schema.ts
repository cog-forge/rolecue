import { z } from "zod";

// GET/POST .../ai-advice. The advice is machine output the Recruiter asked for: a verdict from a decision
// model, its probability, and reasons written by a chat model or read from the scores. It is advice only.
export const hiringAdviceSchema = z.object({
  application_id: z.uuid(),
  verdict: z.enum(["hire", "no_hire"]),
  // The decision model's probability of hire, 0 to 1.
  confidence: z.number().min(0).max(1),
  summary: z.string(),
  strengths: z.array(z.string()),
  concerns: z.array(z.string()),
  // "scores" when the chat model could not write the reasons and they were read from the scores.
  explanation_source: z.enum(["model", "scores"]),
  source: z.literal("ai"),
  generated_at: z.iso.datetime({ offset: true }),
});
export type HiringAdvice = z.infer<typeof hiringAdviceSchema>;

// available is false when the server has no decision model; the button is then not shown.
export const hiringAdviceStateSchema = z.object({
  available: z.boolean(),
  advice: hiringAdviceSchema.nullable(),
});
export type HiringAdviceState = z.infer<typeof hiringAdviceStateSchema>;

export const hiringAdviceStateEnvelopeSchema = z.object({
  success: z.literal(true),
  data: hiringAdviceStateSchema,
});

export const hiringAdviceEnvelopeSchema = z.object({
  success: z.literal(true),
  data: hiringAdviceSchema,
});
