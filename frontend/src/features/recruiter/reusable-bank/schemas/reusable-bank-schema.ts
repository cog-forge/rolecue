import { z } from "zod";

export const reusableBankStatuses = [
  "active",
  "needs_attention",
  "archived",
] as const;
export type ReusableBankStatus = (typeof reusableBankStatuses)[number];

// The built-in values. An account can add its own difficulties and question types, so a stored value is any
// key (lower-case letters, digits, underscores); the lists below are only the defaults.
export const reusableBankDifficulties = ["easy", "medium", "hard"] as const;
export type ReusableBankDifficulty = string;
export const optionKeySchema = z.string().regex(/^[a-z0-9_]{1,40}$/);

export const reusableBankQuestionTypes = [
  "conceptual",
  "practical",
  "debugging",
  "problem_solving",
  "system_design",
  "behavioral",
] as const;
export type ReusableBankQuestionType = string;

export const reusableBankSorts = [
  "updated_desc",
  "created_desc",
  "most_used",
] as const;
export type ReusableBankSort = (typeof reusableBankSorts)[number];

// Canonical seeded seniority levels from migration 000007_seed_levels.up.sql.
export const SENIORITY_LEVEL_OPTIONS = [
  { id: "00000000-0000-4000-8000-000000000001", slug: "intern" },
  { id: "00000000-0000-4000-8000-000000000002", slug: "junior" },
  { id: "00000000-0000-4000-8000-000000000003", slug: "mid" },
  { id: "00000000-0000-4000-8000-000000000004", slug: "senior" },
  { id: "00000000-0000-4000-8000-000000000005", slug: "lead" },
] as const;

export type SenioritySlug = (typeof SENIORITY_LEVEL_OPTIONS)[number]["slug"];

export function toSenioritySlug(name: string | null): SenioritySlug | null {
  if (!name) return null;
  const lower = name.toLowerCase();
  const found = SENIORITY_LEVEL_OPTIONS.find((opt) => opt.slug === lower);
  return found ? found.slug : null;
}

export const MAX_QUESTION_RUNES = 1000;
export const MAX_ANSWER_RUNES = 1000;
export const MAX_ANSWER_WORDS = 100;
export const MAX_TAGS = 10;
export const MAX_TAG_RUNES = 32;

export const runeLength = (value: string) => Array.from(value.trim()).length;
export const wordCount = (value: string) => {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};

export const questionTopicSchema = z.object({
  id: z.uuid(),
  parent_id: z.uuid().nullable(),
  depth: z.number().int().min(1).max(8),
  slug: z.string(),
  name: z.string(),
  path: z.string(),
  is_custom: z.boolean().default(false),
  question_count: z.number().int().nonnegative().default(0),
});
export type QuestionTopic = z.infer<typeof questionTopicSchema>;

export const reusableQuestionSchema = z.object({
  id: z.uuid(),
  source_type: z.enum(["manual", "job_posting", "practice_interview"]),
  content: z.string(),
  tags: z.array(z.string()).default([]),
  topic_id: z.uuid().nullable().optional().default(null),
  topic_name: z.string().nullable().optional().default(null),
  topic_path: z.string().nullable().optional().default(null),
  level_id: z.uuid().nullable(),
  level_name: z.string().nullable(),
  difficulty: optionKeySchema.nullable(),
  question_type: z
    .enum(reusableBankQuestionTypes)
    .nullable()
    .optional()
    .default(null),
  rubric_id: z.uuid().nullable(),
  rubric_name: z.string().nullable(),
  expected_answer: z.string().nullable(),
  is_active: z.boolean(),
  rubric_needs_update: z.boolean(),
  answer_missing: z.boolean(),
  ready_for_import: z.boolean(),
  import_count: z.number().int().nonnegative(),
  last_imported_at: z.iso.datetime({ offset: true }).nullable(),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
});
export type ReusableQuestion = z.infer<typeof reusableQuestionSchema>;

export const existingSummarySchema = z.object({
  id: z.uuid(),
  content: z.string(),
  rubric_id: z.uuid().nullable(),
  expected_answer: z.string().nullable(),
  tags: z.array(z.string()).default([]),
  topic_id: z.uuid().nullable().optional().default(null),
  topic_name: z.string().nullable().optional().default(null),
  topic_path: z.string().nullable().optional().default(null),
  level_id: z.uuid().nullable(),
  difficulty: optionKeySchema.nullable(),
  question_type: z
    .enum(reusableBankQuestionTypes)
    .nullable()
    .optional()
    .default(null),
  updated_at: z.iso.datetime({ offset: true }),
});
export type ExistingSummary = z.infer<typeof existingSummarySchema>;

export const duplicateConflictDetailsSchema = z.object({
  existing: existingSummarySchema,
  similarity_score: z.number(),
});
export type DuplicateConflictDetails = z.infer<
  typeof duplicateConflictDetailsSchema
>;

export const bankSummarySchema = z.object({
  active_count: z.number().int().nonnegative(),
  archived_count: z.number().int().nonnegative(),
  needs_attention_count: z.number().int().nonnegative(),
  max_capacity: z.number().int().positive(),
});
export type BankSummary = z.infer<typeof bankSummarySchema>;

export const reusableBankListSchema = z.object({
  items: z.array(reusableQuestionSchema),
  pagination: z.object({
    limit: z.number().int(),
    offset: z.number().int(),
    total: z.number().int(),
  }),
  summary: bankSummarySchema,
});
export type ReusableBankList = z.infer<typeof reusableBankListSchema>;

export const bulkSavePreviewItemSchema = z.object({
  core_question_id: z.uuid(),
  content: z.string(),
  rubric_id: z.uuid().nullable(),
  rubric_name: z.string().nullable(),
  expected_answer: z.string().nullable(),
  level_id: z.uuid().nullable(),
  topic_id: z.uuid().nullable().optional().default(null),
  topic_name: z.string().nullable().optional().default(null),
  topic_path: z.string().nullable().optional().default(null),
  tags: z.array(z.string()).default([]),
  difficulty: optionKeySchema.nullable(),
  question_type: z
    .enum(reusableBankQuestionTypes)
    .nullable()
    .optional()
    .default(null),
  status: z.enum(["new", "exact_duplicate", "similar", "semantic_duplicate"]),
  match_layer: z.enum(["exact", "lexical", "semantic"]).optional(),
  match_reason: z.string().optional(),
  similarity_score: z.number().optional(),
  existing: existingSummarySchema.optional(),
  duplicate_of_core_question_id: z.uuid().optional(),
});
export type BulkSavePreviewItem = z.infer<typeof bulkSavePreviewItemSchema>;

export const bulkSavePreviewResultSchema = z.object({
  preview_id: z.uuid().optional(),
  items: z.array(bulkSavePreviewItemSchema),
  summary: bankSummarySchema,
  topics: z.array(questionTopicSchema).optional().default([]),
});
export type BulkSavePreviewResult = z.infer<typeof bulkSavePreviewResultSchema>;

export const bulkSaveOutcomeSchema = z.object({
  core_question_id: z.uuid(),
  status: z.enum([
    "saved",
    "replaced",
    "merged",
    "skipped_duplicate",
    "skipped_capacity_limit",
    "failed_stale",
    "failed_duplicate_conflict",
    "failed_invalid_rubric",
  ]),
  question_id: z.uuid().optional(),
});
export type BulkSaveOutcome = z.infer<typeof bulkSaveOutcomeSchema>;

export const bulkSaveConfirmResultSchema = z.object({
  outcomes: z.array(bulkSaveOutcomeSchema),
  saved_count: z.number().int().nonnegative(),
  replaced_count: z.number().int().nonnegative(),
  merged_count: z.number().int().nonnegative().optional().default(0),
  skipped_count: z.number().int().nonnegative(),
  failed_count: z.number().int().nonnegative(),
  summary: bankSummarySchema,
});
export type BulkSaveConfirmResult = z.infer<typeof bulkSaveConfirmResultSchema>;

const envelope = <T extends z.ZodType>(data: T) =>
  z.object({ success: z.literal(true), data });

export const reusableBankListEnvelopeSchema = envelope(reusableBankListSchema);
export const reusableQuestionEnvelopeSchema = envelope(reusableQuestionSchema);
export const reusableBankTagsEnvelopeSchema = envelope(
  z.object({ tags: z.array(z.string()) }),
);
export const reusableBankTopicsEnvelopeSchema = envelope(
  z.object({ topics: z.array(questionTopicSchema) }),
);
export const questionTopicEnvelopeSchema = envelope(questionTopicSchema);
export const bulkSavePreviewEnvelopeSchema = envelope(
  bulkSavePreviewResultSchema,
);
export const bulkSaveConfirmEnvelopeSchema = envelope(
  bulkSaveConfirmResultSchema,
);

export const frameworkChunkSchema = z.object({
  id: z.uuid(),
  framework_id: z.uuid(),
  chunk_index: z.number().int(),
  section_title: z.string(),
  content: z.string(),
  difficulty_hint: z
    .enum(reusableBankDifficulties)
    .nullable()
    .optional()
    .default(null),
  keywords: z.array(z.string()).default([]),
});
export type FrameworkChunk = z.infer<typeof frameworkChunkSchema>;

export const classificationFrameworkSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string().default(""),
  source_url: z.string().default(""),
  raw_content: z.string().optional().default(""),
  is_default: z.boolean().default(false),
  is_active: z.boolean().default(true),
  chunk_count: z.number().int().nonnegative().default(0),
  chunks: z.array(frameworkChunkSchema).optional().default([]),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
});
export type ClassificationFramework = z.infer<
  typeof classificationFrameworkSchema
>;

export const classificationFrameworksEnvelopeSchema = envelope(
  z.object({ frameworks: z.array(classificationFrameworkSchema) }),
);
export const classificationFrameworkEnvelopeSchema = envelope(
  classificationFrameworkSchema,
);

export const bulkClassifyItemSchema = z.object({
  core_question_id: z.uuid(),
  topic_id: z.uuid().nullable().optional().default(null),
  topic_name: z.string().nullable().optional().default(null),
  topic_path: z.string().nullable().optional().default(null),
  question_type: z
    .enum(reusableBankQuestionTypes)
    .nullable()
    .optional()
    .default(null),
  difficulty: z
    .enum(reusableBankDifficulties)
    .nullable()
    .optional()
    .default(null),
  difficulty_reason: z.string().optional().default(""),
  tags: z.array(z.string()).default([]),
  basis: z.enum(["your_bank", "ai", "rules"]).optional().default("rules"),
  similar_count: z.number().int().optional().default(0),
});
export const bulkClassifyResultSchema = z.object({
  framework_id: z.uuid().nullable().optional().default(null),
  framework_name: z.string().optional().default(""),
  items: z.array(bulkClassifyItemSchema),
});
export const bulkClassifyEnvelopeSchema = envelope(bulkClassifyResultSchema);

export type ReusableQuestionValidationMessages = {
  contentRequired: string;
  contentMax: string;
  tagLength: string;
  tagsMax: string;
  answerMaxChars: string;
  answerMaxWords: string;
};

const defaultValidationMessages: ReusableQuestionValidationMessages = {
  contentRequired: "Question text is required.",
  contentMax: `Keep the question to ${MAX_QUESTION_RUNES} characters or fewer.`,
  tagLength: `Each tag must be 1 to ${MAX_TAG_RUNES} characters.`,
  tagsMax: `Use at most ${MAX_TAGS} tags.`,
  answerMaxChars: `Keep the reference answer to ${MAX_ANSWER_RUNES} characters or fewer.`,
  answerMaxWords: `Keep the reference answer to ${MAX_ANSWER_WORDS} words or fewer.`,
};

export function createReusableQuestionFormSchema(
  messages: ReusableQuestionValidationMessages = defaultValidationMessages,
) {
  return z.object({
    content: z
      .string()
      .refine((value) => runeLength(value) >= 1, messages.contentRequired)
      .refine(
        (value) => runeLength(value) <= MAX_QUESTION_RUNES,
        messages.contentMax,
      ),
    tags: z
      .array(
        z
          .string()
          .refine(
            (tag) => runeLength(tag) >= 1 && runeLength(tag) <= MAX_TAG_RUNES,
            messages.tagLength,
          ),
      )
      .max(MAX_TAGS, messages.tagsMax),
    level_id: z.string(),
    difficulty: z.union([optionKeySchema, z.literal("")]),
    question_type: z.union([optionKeySchema, z.literal("")]),
    rubric_id: z.string(),
    expected_answer: z
      .string()
      .refine(
        (value) => runeLength(value) <= MAX_ANSWER_RUNES,
        messages.answerMaxChars,
      )
      .refine(
        (value) => wordCount(value) <= MAX_ANSWER_WORDS,
        messages.answerMaxWords,
      ),
  });
}

export const reusableQuestionFormSchema = createReusableQuestionFormSchema();
export type ReusableQuestionFormValues = z.infer<
  typeof reusableQuestionFormSchema
>;
