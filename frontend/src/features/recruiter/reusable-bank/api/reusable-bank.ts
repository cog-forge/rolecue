import axios from "axios";
import { apiClient } from "@/lib/api/client";
import {
  bulkClassifyEnvelopeSchema,
  bulkSaveConfirmEnvelopeSchema,
  bulkSavePreviewEnvelopeSchema,
  classificationFrameworksEnvelopeSchema,
  duplicateConflictDetailsSchema,
  questionTopicEnvelopeSchema,
  reusableBankListEnvelopeSchema,
  reusableBankTagsEnvelopeSchema,
  reusableBankTopicsEnvelopeSchema,
  reusableQuestionEnvelopeSchema,
  type DuplicateConflictDetails,
  type ReusableBankDifficulty,
  type ReusableBankQuestionType,
  type ReusableBankSort,
  type ReusableBankStatus,
} from "../schemas/reusable-bank-schema";

export type ReusableBankFilters = {
  status?: ReusableBankStatus;
  ready_only?: boolean;
  search?: string;
  tags?: string[];
  topic_path?: string;
  level_id?: string;
  difficulty?: ReusableBankDifficulty | "";
  question_type?: ReusableBankQuestionType | "";
  rubric_id?: string;
  metric_ids?: string[];
  sort?: ReusableBankSort;
  limit?: number;
  offset?: number;
};

// Distinct TanStack Query root key (separate from posting questionBankKeys = ["recruiter-question-bank", userId]).
export const reusableBankKeys = {
  all: (userId: string) => ["reusable-question-bank", userId] as const,
  list: (userId: string, filters: ReusableBankFilters) =>
    [...reusableBankKeys.all(userId), "list", filters] as const,
  tags: (userId: string) => [...reusableBankKeys.all(userId), "tags"] as const,
  topics: (userId: string) =>
    [...reusableBankKeys.all(userId), "topics"] as const,
  frameworks: (userId: string) =>
    [...reusableBankKeys.all(userId), "frameworks"] as const,
};

const BASE = "/recruiter/question-bank";

export async function listReusableQuestions(
  filters: ReusableBankFilters,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.ready_only) params.set("ready_only", "true");
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  for (const tag of filters.tags ?? []) {
    if (tag.trim()) params.append("tags", tag.trim());
  }
  if (filters.topic_path) params.set("topic_path", filters.topic_path);
  if (filters.level_id) params.set("level_id", filters.level_id);
  if (filters.difficulty) params.set("difficulty", filters.difficulty);
  if (filters.question_type) params.set("question_type", filters.question_type);
  if (filters.rubric_id) params.set("rubric_id", filters.rubric_id);
  for (const metricId of filters.metric_ids ?? []) {
    if (metricId) params.append("metric_ids", metricId);
  }
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));

  const res = await apiClient.get<unknown>(`${BASE}?${params.toString()}`, {
    signal,
  });
  return reusableBankListEnvelopeSchema.parse(res.data).data;
}

export async function listReusableBankTags(signal?: AbortSignal) {
  const res = await apiClient.get<unknown>(`${BASE}/tags`, { signal });
  return reusableBankTagsEnvelopeSchema.parse(res.data).data.tags;
}

export async function listReusableBankTopics(signal?: AbortSignal) {
  const res = await apiClient.get<unknown>(`${BASE}/topics`, { signal });
  return reusableBankTopicsEnvelopeSchema.parse(res.data).data.topics;
}

export async function createCustomSubtopic(body: {
  parent_id?: string | null;
  name: string;
}) {
  const payload = body.parent_id
    ? { parent_id: body.parent_id, name: body.name }
    : { name: body.name };
  const res = await apiClient.post<unknown>(`${BASE}/topics`, payload);
  return questionTopicEnvelopeSchema.parse(res.data).data;
}

export type CreateReusableQuestionBody = {
  content: string;
  tags?: string[];
  topic_id?: string | null;
  level_id?: string | null;
  difficulty?: ReusableBankDifficulty | null;
  question_type?: ReusableBankQuestionType | null;
  rubric_id?: string | null;
  expected_answer?: string | null;
  allow_similar?: boolean;
  custom_fields?: Record<string, unknown>;
};

export async function createReusableQuestion(body: CreateReusableQuestionBody) {
  const res = await apiClient.post<unknown>(BASE, body);
  return reusableQuestionEnvelopeSchema.parse(res.data).data;
}

export type UpdateReusableQuestionBody = {
  expected_updated_at: string;
  content?: string;
  tags?: string[];
  topic_id?: string | null;
  level_id?: string | null;
  difficulty?: ReusableBankDifficulty | null;
  question_type?: ReusableBankQuestionType | null;
  rubric_id?: string | null;
  expected_answer?: string | null;
  is_active?: boolean;
};

export async function updateReusableQuestion(
  id: string,
  body: UpdateReusableQuestionBody,
) {
  const res = await apiClient.patch<unknown>(
    `${BASE}/${encodeURIComponent(id)}`,
    body,
  );
  return reusableQuestionEnvelopeSchema.parse(res.data).data;
}

export async function deleteReusableQuestion(id: string) {
  await apiClient.delete(`${BASE}/${encodeURIComponent(id)}`);
}

export async function previewBulkSave(
  body: {
    posting_id: string;
    core_question_ids: string[];
    tags?: string[];
    difficulty?: ReusableBankDifficulty | null;
    /** Fast duplicate check only; the AI meaning check runs in a second call. */
    skip_semantic?: boolean;
  },
  signal?: AbortSignal,
) {
  const res = await apiClient.post<unknown>(`${BASE}/bulk-save/preview`, body, {
    signal,
  });
  return bulkSavePreviewEnvelopeSchema.parse(res.data).data;
}

export type BulkSaveConfirmItemBody = {
  core_question_id: string;
  action: "save_new" | "skip" | "replace_old" | "merge_tags";
  target_id?: string;
  expected_updated_at?: string;
  tags?: string[];
  topic_id?: string | null;
  level_id?: string | null;
  difficulty?: ReusableBankDifficulty | null;
  question_type?: ReusableBankQuestionType | null;
};

export async function confirmBulkSave(
  body: {
    posting_id: string;
    preview_id?: string;
    items: BulkSaveConfirmItemBody[];
    /** Given to every new question of this save. */
    custom_fields?: Record<string, unknown>;
  },
  idempotencyKey?: string,
) {
  const res = await apiClient.post<unknown>(`${BASE}/bulk-save/confirm`, body, {
    headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
  });
  return bulkSaveConfirmEnvelopeSchema.parse(res.data).data;
}

export async function listClassificationFrameworks(signal?: AbortSignal) {
  const res = await apiClient.get<unknown>(`${BASE}/frameworks`, { signal });
  return classificationFrameworksEnvelopeSchema.parse(res.data).data.frameworks;
}

export async function classifyBulkSave(body: {
  posting_id: string;
  core_question_ids: string[];
  framework_id?: string | null;
}) {
  const res = await apiClient.post<unknown>(`${BASE}/bulk-save/classify`, body);
  return bulkClassifyEnvelopeSchema.parse(res.data).data;
}

export type ParsedDuplicateConflict = {
  code: "QUESTION_BANK_DUPLICATE_ACTIVE" | "QUESTION_BANK_SIMILAR_FOUND";
  details: DuplicateConflictDetails;
};

// Extracts structured 409 conflict details from POST /recruiter/question-bank responses.
export function extractDuplicateConflict(
  error: unknown,
): ParsedDuplicateConflict | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 409) {
    return null;
  }
  const body = error.response.data as {
    error?: { code?: unknown; details?: unknown };
  };
  const code = body?.error?.code;
  if (
    code !== "QUESTION_BANK_DUPLICATE_ACTIVE" &&
    code !== "QUESTION_BANK_SIMILAR_FOUND"
  ) {
    return null;
  }
  const parsed = duplicateConflictDetailsSchema.safeParse(body?.error?.details);
  if (!parsed.success) return null;
  return { code, details: parsed.data };
}
