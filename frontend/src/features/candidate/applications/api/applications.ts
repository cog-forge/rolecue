import { apiClient } from "@/lib/api/client";
import { uploadToStorage } from "@/lib/api/storage-upload";
import {
  APPLICATION_PAGE_SIZE,
  candidateApplicationEnvelopeSchema,
  candidateApplicationPageEnvelopeSchema,
  createdApplicationEnvelopeSchema,
} from "../schemas/candidate-application-schema";
import type { ApplicationListFilters } from "../utils/list-filters";

// Scoped to the user: the lists and details belong to one Candidate.
export const candidateApplicationKeys = {
  all: (userId: string) => ["candidate-applications", userId] as const,
  lists: (userId: string) =>
    [...candidateApplicationKeys.all(userId), "list"] as const,
  list: (userId: string, page: number, filters?: ApplicationListFilters) =>
    [
      ...candidateApplicationKeys.lists(userId),
      page,
      ...(filters ? [filters] : []),
    ] as const,
  details: (userId: string) =>
    [...candidateApplicationKeys.all(userId), "detail"] as const,
  detail: (userId: string, id: string) =>
    [...candidateApplicationKeys.details(userId), id] as const,
};

export async function listCandidateApplications(
  page: number,
  signal?: AbortSignal,
  filters?: ApplicationListFilters,
) {
  const response = await apiClient.get<unknown>("/applications", {
    params: {
      page,
      page_size: APPLICATION_PAGE_SIZE,
      ...(filters?.statuses.length ? { status: filters.statuses } : {}),
      ...(filters && filters.sort !== "recent" ? { sort: filters.sort } : {}),
    },
    // The API reads repeated keys (status=a&status=b), not status[]=a.
    ...(filters?.statuses.length
      ? { paramsSerializer: { indexes: null } }
      : {}),
    signal,
  });
  return candidateApplicationPageEnvelopeSchema.parse(response.data).data;
}

export async function getCandidateApplication(
  id: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `/applications/${encodeURIComponent(id)}`,
    { signal },
  );
  return candidateApplicationEnvelopeSchema.parse(response.data).data;
}

// The CV goes through the standard presigned upload, then the Application is created with it.
// onProgress receives whole percentages of the upload.
export async function uploadApplicationCv(
  postingId: string,
  file: File,
  onProgress?: (percent: number) => void,
  // The candidate confirmed a file that does not read like a CV.
  sendAnyway = false,
) {
  const applications = `/job-board/${encodeURIComponent(postingId)}/applications`;
  const id = await uploadToStorage(
    `${applications}/cv-uploads`,
    { content_type: "application/pdf", size_bytes: file.size },
    file,
    { onProgress },
  );
  const response = await apiClient.post<unknown>(applications, {
    cv_upload_id: id,
    ...(sendAnyway ? { send_anyway: true } : {}),
  });
  return createdApplicationEnvelopeSchema.parse(response.data).data;
}

export async function withdrawApplication(id: string) {
  const response = await apiClient.post<unknown>(
    `/applications/${encodeURIComponent(id)}/withdraw`,
  );
  return candidateApplicationEnvelopeSchema.parse(response.data).data;
}
