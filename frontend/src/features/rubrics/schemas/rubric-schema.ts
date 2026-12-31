import { z } from "zod";

export const criterionSchema = z.object({
  id: z.uuid().optional(),
  metric_id: z.uuid(),
  metric_name: z.string().optional(),
  name: z.string(),
  max_points: z.number().int(),
  scoring_guide: z.string(),
});
export const rubricSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  question_type: z.string(),
  scope: z.enum(["system", "recruiter"]),
  is_active: z.boolean(),
  updated_at: z.string(),
  created_at: z.string(),
  criteria_count: z.number(),
  max_points: z.number(),
  is_own: z.boolean(),
  can_manage: z.boolean(),
  locked: z.boolean(),
  reference_count: z.number().optional(),
  criteria: z.array(criterionSchema).optional(),
});
export const rubricEnvelopeSchema = z.object({
  success: z.literal(true),
  data: rubricSchema,
});
export const rubricPageEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(rubricSchema).nullable(),
    pagination: z.object({ total: z.number() }),
  }),
});
export const rubricMetricsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(z.object({ id: z.uuid(), name: z.string() })),
  }),
});
export type Rubric = z.infer<typeof rubricSchema>;
export type RubricValues = {
  name: string;
  description: string;
  question_type: string;
  criteria: z.infer<typeof criterionSchema>[];
};
export function createRubricFormSchema(
  required: string,
  invalid: string,
  metricIds: readonly string[],
  // The API's own rules (an AI grades by these words), worded for the field they sit under.
  rules: { name: string; guide: string; points: string } = {
    name: invalid,
    guide: invalid,
    points: invalid,
  },
) {
  const text = (max: number) =>
    z.string().trim().min(1, required).max(max, invalid);
  const named = (max: number) =>
    text(max).refine(
      (value) => [...value].length >= 3 && /\p{L}/u.test(value),
      rules.name,
    );
  return z.object({
    name: named(120),
    description: z.string().trim().max(1000, invalid),
    question_type: text(64).regex(/^[a-z][a-z0-9_]*$/, invalid),
    criteria: z
      .array(
        z.object({
          id: z.uuid().optional(),
          metric_id: z
            .uuid(invalid)
            .refine((id) => metricIds.includes(id), invalid),
          name: named(160),
          max_points: z
            .number(rules.points)
            .int(rules.points)
            .min(1, rules.points)
            .max(10, rules.points),
          scoring_guide: text(2000).refine(
            (value) => [...value].length >= 20 && /\p{L}/u.test(value),
            rules.guide,
          ),
        }),
      )
      .min(1, required)
      .max(10, invalid),
  });
}
export const emptyCriterion = () => ({
  metric_id: "",
  name: "",
  max_points: 1,
  scoring_guide: "",
});
