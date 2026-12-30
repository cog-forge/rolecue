import { apiClient } from "@/lib/api/client";
import { z } from "zod";
import {
  applicationDetailEnvelopeSchema,
  screeningEnvelopeSchema,
} from "../schemas/application-detail-schema";
import {
  hiringAdviceEnvelopeSchema,
  hiringAdviceStateEnvelopeSchema,
} from "../schemas/hiring-advice-schema";
import {
  videoAnalysisEnvelopeSchema,
  videoAnalysisStateEnvelopeSchema,
} from "../schemas/video-analysis-schema";
import { postingPageEnvelopeSchema } from "@/features/recruiter/job-postings/schemas/job-posting-schema";
import { applicationPageEnvelopeSchema } from "../schemas/application-schema";
import {
  interviewReportEnvelopeSchema,
  recordingEnvelopeSchema,
  transcriptEnvelopeSchema,
} from "../schemas/interview-evidence-schema";
import {
  applicationApiParams,
  type ApplicationFilters,
} from "../utils/application-filters";

export const applicationKeys = {
  all: (userId: string) => ["recruiter-applications", userId] as const,
  pendingCount: (userId: string) =>
    [...applicationKeys.all(userId), "pending-count"] as const,
  posting: (userId: string, postingId: string, filters: ApplicationFilters) =>
    [...applicationKeys.all(userId), "posting", postingId, filters] as const,
  own: (userId: string, filters: ApplicationFilters) =>
    [...applicationKeys.all(userId), "own", filters] as const,
  postingOptions: (userId: string) =>
    [...applicationKeys.all(userId), "posting-options"] as const,
  postingOptionSearch: (userId: string, search: string) =>
    [...applicationKeys.postingOptions(userId), search] as const,
  detail: (userId: string, postingId: string, applicationId: string) =>
    [
      ...applicationKeys.all(userId),
      "detail",
      postingId,
      applicationId,
    ] as const,
  report: (userId: string, interviewId: string) =>
    [...applicationKeys.all(userId), "report", interviewId] as const,
  recording: (userId: string, postingId: string, applicationId: string) =>
    [
      ...applicationKeys.all(userId),
      "recording",
      postingId,
      applicationId,
    ] as const,
  videoAnalysis: (userId: string, postingId: string, applicationId: string) =>
    [
      ...applicationKeys.all(userId),
      "video-analysis",
      postingId,
      applicationId,
    ] as const,
  transcript: (userId: string, postingId: string, applicationId: string) =>
    [
      ...applicationKeys.all(userId),
      "transcript",
      postingId,
      applicationId,
    ] as const,
  advice: (userId: string, postingId: string, applicationId: string) =>
    [
      ...applicationKeys.all(userId),
      "advice",
      postingId,
      applicationId,
    ] as const,
};

const applicationPath = (postingId: string, applicationId: string) =>
  `/job-postings/${encodeURIComponent(postingId)}/applications/${encodeURIComponent(applicationId)}`;

const pendingCountEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({ count: z.number().int().nonnegative() }),
});

export async function getPendingApplicationCount(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>(
    "/recruiter/applications/pending-count",
    { signal },
  );
  return pendingCountEnvelopeSchema.parse(response.data).data.count;
}

export async function listPostingApplications(
  postingId: string,
  filters: ApplicationFilters,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `/job-postings/${encodeURIComponent(postingId)}/applications`,
    { params: applicationApiParams(filters, false), signal },
  );
  return applicationPageEnvelopeSchema.parse(response.data).data;
}

export async function listOwnApplications(
  filters: ApplicationFilters,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>("/recruiter/applications", {
    params: applicationApiParams(filters, true),
    signal,
  });
  return applicationPageEnvelopeSchema.parse(response.data).data;
}

// Postings the inbox can be narrowed to: the ones that can hold Applications. The API matches
// the title (case-insensitive) and the status, so a search reaches every posting, not only the
// first page; one page of the API maximum is shown at a time.
export const POSTING_OPTION_STATUSES = [
  "open",
  "intake_closed",
  "closed",
] as const;
export const POSTING_OPTIONS_LIMIT = 100;
export const POSTING_SEARCH_MAX = 200;

export async function listPostingOptions(search: string, signal?: AbortSignal) {
  // URLSearchParams repeats `status`; axios would otherwise send `status[]=`.
  const params = new URLSearchParams({
    limit: String(POSTING_OPTIONS_LIMIT),
    offset: "0",
  });
  for (const status of POSTING_OPTION_STATUSES) params.append("status", status);
  const needle = search.trim();
  if (needle) params.set("search", needle);
  const response = await apiClient.get<unknown>("/job-postings", {
    params,
    signal,
  });
  const page = postingPageEnvelopeSchema.parse(response.data).data;
  return { items: page.items, total: page.pagination.total };
}

export async function getApplicationDetail(
  postingId: string,
  applicationId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    applicationPath(postingId, applicationId),
    { signal },
  );
  return applicationDetailEnvelopeSchema.parse(response.data).data;
}

export async function approveApplicationCv(
  postingId: string,
  applicationId: string,
) {
  const response = await apiClient.post<unknown>(
    `${applicationPath(postingId, applicationId)}/approve-cv`,
    {},
  );
  return screeningEnvelopeSchema.parse(response.data).data;
}

// Queues a failed evaluation again; the server grades it shortly after.
export async function retryEvaluation(
  postingId: string,
  applicationId: string,
) {
  await apiClient.post(
    `${applicationPath(postingId, applicationId)}/evaluation/retry`,
    {},
  );
}

// The reason is optional; an empty body rejects without one (RejectCVRequest.reject_reason).
export async function rejectApplicationCv(
  postingId: string,
  applicationId: string,
  reason?: string,
) {
  const body = reason ? { reject_reason: reason } : {};
  const response = await apiClient.post<unknown>(
    `${applicationPath(postingId, applicationId)}/reject-cv`,
    body,
  );
  return screeningEnvelopeSchema.parse(response.data).data;
}

// The evaluation of an interview, read on demand by the owning Recruiter.
export async function getInterviewReport(
  interviewId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `/interviews/${encodeURIComponent(interviewId)}/report`,
    { signal },
  );
  return interviewReportEnvelopeSchema.parse(response.data).data;
}

export async function getApplicationRecording(
  postingId: string,
  applicationId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `${applicationPath(postingId, applicationId)}/recording`,
    { signal },
  );
  return recordingEnvelopeSchema.parse(response.data).data;
}

export async function getApplicationTranscript(
  postingId: string,
  applicationId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `${applicationPath(postingId, applicationId)}/transcript`,
    { signal },
  );
  return transcriptEnvelopeSchema.parse(response.data).data;
}

// The final decision. Only the fields the Go DTO accepts are sent; the reason is sent only when given.
// The response is the updated Application Detail.
export async function decideApplication(
  postingId: string,
  applicationId: string,
  decision: "approve" | "reject",
  reason?: string,
) {
  const body = reason ? { decision, reason } : { decision };
  const response = await apiClient.post<unknown>(
    `${applicationPath(postingId, applicationId)}/decision`,
    body,
  );
  return applicationDetailEnvelopeSchema.parse(response.data).data;
}

// Whether AI hiring advice is on, and the advice already stored for the Application. Reading never calls a
// model and never spends AI usage.
export async function getHiringAdvice(
  postingId: string,
  applicationId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `${applicationPath(postingId, applicationId)}/ai-advice`,
    { signal },
  );
  return hiringAdviceStateEnvelopeSchema.parse(response.data).data;
}

// Asks the models for advice. Only the Recruiter's click calls this: it runs a decision model and a chat model
// and spends one unit of the daily AI usage. A second call returns the stored advice.
export async function requestHiringAdvice(
  postingId: string,
  applicationId: string,
) {
  const response = await apiClient.post<unknown>(
    `${applicationPath(postingId, applicationId)}/ai-advice`,
    {},
    // The decision model and the writer can take a while, longer than the default request timeout.
    { timeout: 60_000 },
  );
  return hiringAdviceEnvelopeSchema.parse(response.data).data;
}

// Whether video analysis is on, and the analysis already asked for. Reading never calls the analyzer and
// costs nothing. A finished analysis is written to the access audit like a recording read.
export async function getVideoAnalysis(
  postingId: string,
  applicationId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `${applicationPath(postingId, applicationId)}/video-analysis`,
    { signal },
  );
  return videoAnalysisStateEnvelopeSchema.parse(response.data).data;
}

// Asks for the analysis. Only the Recruiter's click calls this: it queues the whole recording for the analyzer,
// which bills by the minute of video. The server answers at once and the screen polls the read above. Asking
// again returns the analysis that exists; only a failed one starts again.
export async function requestVideoAnalysis(
  postingId: string,
  applicationId: string,
) {
  const response = await apiClient.post<unknown>(
    `${applicationPath(postingId, applicationId)}/video-analysis`,
    {},
  );
  return videoAnalysisEnvelopeSchema.parse(response.data).data;
}
