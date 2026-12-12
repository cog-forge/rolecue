import type { useTranslations } from "next-intl";
import { z } from "zod";
import { coverageSchema } from "@/lib/api/coverage-schema";

// Mirrors the Go KAN-79 contract (snake_case, like every new feature).
export const postingStatusSchema = z.enum([
  "pending",
  "open",
  "intake_closed",
  "closed",
  "rejected",
]);
export type PostingStatus = z.infer<typeof postingStatusSchema>;

export const coreQuestionSchema = z.object({
  id: z.uuid(),
  content: z.string(),
});
export type CoreQuestion = z.infer<typeof coreQuestionSchema>;

// Difficulty step of a core question (KAN-412); a question without one is medium.
export const difficulties = ["easy", "medium", "hard"] as const;
export const difficultySchema = z.enum(difficulties);
export type Difficulty = z.infer<typeof difficultySchema>;

// A metric the bank covers but not at every step: a hint, never a submit gate.
export const difficultyGapSchema = z.object({
  metric_id: z.uuid(),
  metric_name: z.string(),
  missing: z.array(difficultySchema),
});
export type DifficultyGap = z.infer<typeof difficultyGapSchema>;

export const bankQuestionSchema = coreQuestionSchema.extend({
  difficulty: difficultySchema.default("medium"),
  rubric_id: z.uuid().nullable().default(null),
  expected_answer: z.string().nullable().default(null),
  grading_incomplete: z.boolean().default(true),
  grading_issues: z
    .array(
      z.enum([
        "missing_rubric",
        "rubric_archived",
        "rubric_unavailable",
        "missing_expected_answer",
        "expected_answer_invalid",
      ]),
    )
    .default(["missing_rubric", "missing_expected_answer"]),
  revision: z.string().default(""),
  source_bank_question_id: z.uuid().nullable().optional().default(null),
  saved_in_bank: z.boolean().optional().default(false),
  admin_comment: z.string().nullable().optional().default(null),
});
export type BankQuestion = z.infer<typeof bankQuestionSchema>;

export const bankSchema = z.object({
  questions: z.array(bankQuestionSchema),
  grading_ready: z.boolean().default(false),
  grading_incomplete_count: z.number().int().nonnegative().optional(),
  max_expected_answer_length: z.number().int().positive().default(1000),
  max_expected_answer_words: z.number().int().positive().default(100),
  expected_answer_guidance_words: z.number().int().positive().default(80),
  max_bulk_questions: z.number().int().positive().default(100),
  posting_status: postingStatusSchema,
  editable: z.boolean(),
  max_question_length: z.number().int().positive(),
  max_bank_size: z.number().int().positive().optional().default(100),
  generation_size: z.number().int().nonnegative(),
  target_question_count: z
    .number()
    .int()
    .min(1)
    .max(100)
    .nullable()
    .optional()
    .default(null),
  level_id: z.uuid().nullable().optional().default(null),
  // True once the Recruiter sent the posting to the Admin queue.
  review_submitted: z.boolean(),
  review_withdrawn_at: z.iso
    .datetime({ offset: true })
    .nullable()
    .optional()
    .default(null),
  // Whether the bank measures every metric the posting is scored on (KAN-377); the server recomputes it
  // after every change, and the bank is refetched after each one.
  coverage: coverageSchema.nullable().optional(),
  difficulty_gaps: z.array(difficultyGapSchema).optional().default([]),
});
export type Bank = z.infer<typeof bankSchema>;

const envelope = <T extends z.ZodType>(data: T) =>
  z.object({ success: z.literal(true), data });

export const bankEnvelopeSchema = envelope(bankSchema);
export const bankMutationSchema = z.object({
  questions: z.array(bankQuestionSchema),
  coverage: coverageSchema.nullable().optional(),
  review_submitted: z.boolean().optional(),
  review_withdrawn_at: z.iso.datetime({ offset: true }).nullable().optional(),
});
export type BankMutation = z.infer<typeof bankMutationSchema>;
export const generatedEnvelopeSchema = envelope(bankMutationSchema);

export const questionMutationSchema = bankQuestionSchema.extend({
  coverage: coverageSchema.nullable().optional(),
  review_submitted: z.boolean().optional(),
  review_withdrawn_at: z.iso.datetime({ offset: true }).nullable().optional(),
});
export type QuestionMutation = z.infer<typeof questionMutationSchema>;
export const questionEnvelopeSchema = envelope(questionMutationSchema);

export const importFromBankResultSchema = z.object({
  questions: z.array(bankQuestionSchema),
  imported: z.number().int().nonnegative(),
  skipped_already_in_posting: z.number().int().nonnegative(),
  skipped_not_ready: z.number().int().nonnegative(),
  review_submitted: z.boolean(),
  review_withdrawn_at: z.iso
    .datetime({ offset: true })
    .nullable()
    .optional()
    .default(null),
  coverage: coverageSchema.nullable().optional(),
});
export type ImportFromBankResult = z.infer<typeof importFromBankResultSchema>;
export const importFromBankEnvelopeSchema = envelope(
  importFromBankResultSchema,
);

// Go counts runes, so the limit counts Unicode code points, after trimming like the server does.
export const questionLength = (value: string) =>
  Array.from(value.trim()).length;

// Translator for the question form's messages; build the schema with
// `useMemo(() => createQuestionFormSchema(max, v), [max, v])`.
export type QuestionValidation = ReturnType<
  typeof useTranslations<"recruiter.questionBank.validation">
>;

export const createQuestionFormSchema = (max: number, t: QuestionValidation) =>
  z.object({
    content: z
      .string()
      .refine((value) => questionLength(value) > 0, t("required"))
      .refine((value) => questionLength(value) <= max, t("max", { max })),
  });
export type QuestionValues = z.infer<
  ReturnType<typeof createQuestionFormSchema>
>;
