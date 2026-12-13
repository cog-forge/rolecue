import { z } from "zod";
import { difficultySchema } from "./question-bank-schema";
export const answerWordCount = (text: string) =>
  text.trim() ? text.trim().split(/\s+/u).length : 0;
// A reference answer has no length limit, so the answer is any text.
export function createGradingSchema() {
  return z.object({
    difficulty: difficultySchema,
    rubric_id: z.string(),
    expected_answer: z.string(),
    reviewed: z.boolean(),
  });
}
export type GradingValues = z.infer<ReturnType<typeof createGradingSchema>>;
