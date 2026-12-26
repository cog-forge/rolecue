import { apiClient } from "@/lib/api/client";
import { postingPolicy } from "@/lib/posting-policy/posting-policy";
import { uploadToStorage, type UploadOptions } from "@/lib/api/storage-upload";
import {
  avatarPageEnvelopeSchema,
  documentEnvelopeSchema,
  documentLinkEnvelopeSchema,
  draftCheckEnvelopeSchema,
  postingEnvelopeSchema,
  postingPageEnvelopeSchema,
  questionImpactEnvelopeSchema,
  suggestionEnvelopeSchema,
  voicePageEnvelopeSchema,
  type CreatePostingBody,
  type DraftBody,
  type PostingPatch,
} from "../schemas/job-posting-schema";
import { listApiParams, type ListFilters } from "../utils/list-filters";

export const jobPostingKeys = {
  all: (userId: string) => ["recruiter-job-postings", userId] as const,
  lists: (userId: string) => [...jobPostingKeys.all(userId), "list"] as const,
  list: (userId: string, filters: ListFilters) =>
    [...jobPostingKeys.lists(userId), filters] as const,
  quota: (userId: string) => [...jobPostingKeys.all(userId), "quota"] as const,
  detail: (userId: string, id: string) =>
    [...jobPostingKeys.all(userId), "detail", id] as const,
  document: (userId: string, id: string) =>
    [...jobPostingKeys.detail(userId, id), "document"] as const,
  voices: (userId: string) =>
    [...jobPostingKeys.all(userId), "voices"] as const,
  avatars: (userId: string) =>
    [...jobPostingKeys.all(userId), "avatars"] as const,
  questionImpact: (
    userId: string,
    id: string,
    body: DraftBody,
    language: string,
  ) =>
    [
      ...jobPostingKeys.all(userId),
      "question-impact",
      id,
      body,
      language,
    ] as const,
  // What the last saves flagged (InputWarnings). Kept only in this tab; the server stores nothing.
  inputWarnings: (userId: string, id: string) =>
    [...jobPostingKeys.all(userId), "input-warnings", id] as const,
};

const postingPath = (id: string) => `/job-postings/${encodeURIComponent(id)}`;
// The pickers show one page of up to 100; the API caps a page there.
const pickerPage = { limit: 100, offset: 0 } as const;

export async function listPostings(filters: ListFilters, signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/job-postings", {
    params: listApiParams(filters),
    signal,
  });
  return postingPageEnvelopeSchema.parse(response.data).data;
}

export async function getPosting(id: string, signal?: AbortSignal) {
  const response = await apiClient.get<unknown>(postingPath(id), { signal });
  return postingEnvelopeSchema.parse(response.data).data;
}

export async function createPosting(body: CreatePostingBody) {
  const response = await apiClient.post<unknown>("/job-postings", body);
  return postingEnvelopeSchema.parse(response.data).data;
}

export async function updatePosting(id: string, patch: PostingPatch) {
  const response = await apiClient.patch<unknown>(postingPath(id), patch);
  return postingEnvelopeSchema.parse(response.data).data;
}

// The body records that the recruiter agreed to this version of the Job Posting Policy.
export async function submitPosting(id: string) {
  const response = await apiClient.post<unknown>(`${postingPath(id)}/submit`, {
    policy_version: postingPolicy.version,
  });
  return postingEnvelopeSchema.parse(response.data).data;
}

export async function resubmitPosting(id: string) {
  const response = await apiClient.post<unknown>(
    `${postingPath(id)}/resubmit`,
    { policy_version: postingPolicy.version },
  );
  return postingEnvelopeSchema.parse(response.data).data;
}

// The standard presigned upload; completing it parses the PDF and returns its text.
export async function uploadDocument(file: File, options?: UploadOptions) {
  const id = await uploadToStorage(
    "/job-postings/document-uploads",
    { content_type: "application/pdf", size_bytes: file.size },
    file,
    options,
  );
  const response = await apiClient.post<unknown>(
    `/job-postings/document-uploads/${encodeURIComponent(id)}/complete`,
    undefined,
    { signal: options?.signal, timeout: 60_000 },
  );
  return documentEnvelopeSchema.parse(response.data).data;
}

export async function getDocumentLink(id: string, signal?: AbortSignal) {
  const response = await apiClient.get<unknown>(`${postingPath(id)}/document`, {
    signal,
  });
  return documentLinkEnvelopeSchema.parse(response.data).data;
}

export async function extractRequirements(rawText: string) {
  const response = await apiClient.post<unknown>("/job-postings/extract", {
    raw_text: rawText,
  });
  return suggestionEnvelopeSchema.parse(response.data).data;
}

// Reasons and suggestions are written in `language`.
export async function checkDraft(
  body: DraftBody,
  language: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.post<unknown>(
    "/job-postings/check-draft",
    body,
    { params: { language }, signal, timeout: 30_000 },
  );
  return draftCheckEnvelopeSchema.parse(response.data).data.issues;
}

// Compares the saved posting with the edit. Reasons are written in `language`.
export async function checkQuestionImpact(
  id: string,
  body: DraftBody,
  language: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.post<unknown>(
    `${postingPath(id)}/question-impact`,
    body,
    { params: { language }, signal, timeout: 30_000 },
  );
  return questionImpactEnvelopeSchema.parse(response.data).data;
}

export async function listVoices(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/voices", {
    params: pickerPage,
    signal,
  });
  return voicePageEnvelopeSchema.parse(response.data).data;
}

export async function listAvatars(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/inventory/avatars", {
    params: pickerPage,
    signal,
  });
  return avatarPageEnvelopeSchema.parse(response.data).data;
}

export async function withdrawPosting(id: string) {
  const response = await apiClient.post<unknown>(`${postingPath(id)}/withdraw`);
  return postingEnvelopeSchema.parse(response.data).data;
}
