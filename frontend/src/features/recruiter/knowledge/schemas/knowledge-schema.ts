import { z } from "zod";

// Mirrors the Go KAN-416 knowledge contract (snake_case).
export const documentStatusSchema = z.enum([
  "processing",
  "review",
  "active",
  "failed",
]);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

export const failureReasonSchema = z.enum([
  "scanned",
  "empty",
  "too_large",
  "unsupported",
  "provider_error",
]);
export type FailureReason = z.infer<typeof failureReasonSchema>;

export const knowledgeDocumentSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  file_name: z.string(),
  mime_type: z.string(),
  size_bytes: z.number(),
  status: documentStatusSchema,
  failure_reason: z.string().optional(),
  replaces_id: z.uuid().optional(),
  passage_count: z.number(),
  posting_count: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type KnowledgeDocument = z.infer<typeof knowledgeDocumentSchema>;

export const passageSchema = z.object({
  id: z.uuid(),
  ordinal: z.number(),
  section_title: z.string(),
  content: z.string(),
});
export type Passage = z.infer<typeof passageSchema>;

export const previewSchema = z.object({
  text: z.string(),
  source: z.enum(["grounded", "general", "fixed"]),
  fixed_reason: z.string().optional(),
  citations: z.array(
    z.object({
      document_title: z.string(),
      section_title: z.string(),
      content: z.string(),
    }),
  ),
});
export type ReversePreview = z.infer<typeof previewSchema>;

export const candidateQuestionSchema = z.object({
  question: z.string(),
  reply: z.string(),
  source: z.enum(["grounded", "general", "fixed"]),
  fixed_reason: z.string().optional(),
  documents: z.array(z.string()),
});
export type CandidateQuestion = z.infer<typeof candidateQuestionSchema>;

const envelope = <T extends z.ZodTypeAny>(data: T) => z.object({ data });
export const documentsEnvelopeSchema = envelope(
  z.array(knowledgeDocumentSchema),
);
export const documentEnvelopeSchema = envelope(knowledgeDocumentSchema);
export const passagesEnvelopeSchema = envelope(z.array(passageSchema));
export const previewEnvelopeSchema = envelope(previewSchema);
export const candidateQuestionsEnvelopeSchema = envelope(
  z.array(candidateQuestionSchema),
);

// Library limits (spec: Recruiter documents).
export const MAX_DOCUMENTS = 50;
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const MAX_QUESTION_CHARS = 500;
export const ACCEPTED_DOCUMENTS = ".pdf,.docx,.md,.markdown,.txt";
