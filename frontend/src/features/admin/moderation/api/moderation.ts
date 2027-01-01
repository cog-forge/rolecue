import { apiClient } from "@/lib/api/client";
import type { AppLocale } from "@/lib/i18n/config";
import {
  aiReviewSummaryEnvelopeSchema,
  postingPageEnvelopeSchema,
  questionCommentEnvelopeSchema,
  reviewPostingEnvelopeSchema,
} from "../schemas/moderation-schema";
import { queueApiParams, type QueueFilters } from "../utils/queue-filters";

export const moderationKeys = {
  all: (userId: string) => ["admin-moderation", userId] as const,
  lists: (userId: string) => [...moderationKeys.all(userId), "list"] as const,
  list: (userId: string, filters: QueueFilters) =>
    [...moderationKeys.lists(userId), filters] as const,
  pendingCount: (userId: string) =>
    [...moderationKeys.lists(userId), "pending-count"] as const,
  detail: (userId: string, id: string) =>
    [...moderationKeys.all(userId), "detail", id] as const,
  aiReview: (userId: string, id: string) =>
    [...moderationKeys.detail(userId, id), "ai-review"] as const,
};

const postingPath = (id: string) =>
  `/admin/job-postings/${encodeURIComponent(id)}`;

export async function listPostings(
  filters: QueueFilters,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>("/admin/job-postings", {
    params: queueApiParams(filters),
    signal,
  });
  return postingPageEnvelopeSchema.parse(response.data).data;
}

export async function getPosting(id: string, signal?: AbortSignal) {
  const response = await apiClient.get<unknown>(postingPath(id), { signal });
  return reviewPostingEnvelopeSchema.parse(response.data).data;
}

// `submissionCount` is the one of the posting on screen: the server refuses to decide a newer submission.
export async function approvePosting(id: string, submissionCount: number) {
  const response = await apiClient.post<unknown>(`${postingPath(id)}/approve`, {
    submission_count: submissionCount,
  });
  return reviewPostingEnvelopeSchema.parse(response.data).data;
}

export async function rejectPosting(
  id: string,
  submissionCount: number,
  rejectReason: string,
  ruleIds: string[],
) {
  const response = await apiClient.post<unknown>(`${postingPath(id)}/reject`, {
    submission_count: submissionCount,
    reject_reason: rejectReason,
    rule_ids: ruleIds,
  });
  return reviewPostingEnvelopeSchema.parse(response.data).data;
}

// `language` is the one the summary and the suggestions are written in. A review usually takes 5 to 20 seconds
// and may take 90, so this request has no client-side timeout.
export async function reviewPostingWithAI(id: string, language: AppLocale) {
  const response = await apiClient.post<unknown>(
    `${postingPath(id)}/ai-review`,
    undefined,
    { params: { language } },
  );
  return aiReviewSummaryEnvelopeSchema.parse(response.data).data;
}

export async function commentQuestion(
  postingId: string,
  questionId: string,
  comment: string,
) {
  const response = await apiClient.patch<unknown>(
    `${postingPath(postingId)}/questions/${encodeURIComponent(questionId)}/comment`,
    { comment },
  );
  return questionCommentEnvelopeSchema.parse(response.data).data;
}

// A count query uses the existing queue total, independent of the current page and filters.
export async function getPendingCount(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/admin/job-postings", {
    params: { status: "pending", limit: 1, offset: 0 },
    signal,
  });
  return postingPageEnvelopeSchema.parse(response.data).data.pagination.total;
}
