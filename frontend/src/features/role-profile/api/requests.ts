import { apiClient } from "@/lib/api/client";
import { putStorageFile } from "@/lib/api/signed-storage-request";
import {
  listEnvelopeSchema,
  profileEnvelopeSchema,
  type RoleSummary,
} from "../schemas/role-profile-schema";
import { entrySchema } from "../schemas/role-entry-schema";
import { reviewSchema, type RoleReview } from "../schemas/role-review-schema";
import {
  documentEnvelopeSchema,
  uploadEnvelopeSchema,
  type UploadTicket,
} from "../schemas/upload-schema";

export const roleProfileKeys = {
  all: (userId: string) => ["role-profiles", userId] as const,
  lists: (userId: string) => [...roleProfileKeys.all(userId), "list"] as const,
  list: (userId: string, offset: number) =>
    [...roleProfileKeys.lists(userId), offset] as const,
  confirmed: (userId: string) =>
    [...roleProfileKeys.lists(userId), "confirmed"] as const,
  search: (userId: string) =>
    [...roleProfileKeys.lists(userId), "search"] as const,
  detail: (userId: string, id: string) =>
    [...roleProfileKeys.all(userId), "detail", id] as const,
};

export const ROLE_PROFILES_PAGE_SIZE = 20;

const path = (id: string) => `/role-profiles/${encodeURIComponent(id)}`;
export async function listRoleProfiles(
  offset: number,
  signal?: AbortSignal,
  limit = ROLE_PROFILES_PAGE_SIZE,
) {
  const response = await apiClient.get<unknown>("/role-profiles", {
    params: { limit, offset },
    signal,
  });
  return listEnvelopeSchema.parse(response.data).data;
}

// The API cannot filter by status, so a user whose newest profiles are all drafts would see none of the
// confirmed ones on page one. Walk further pages (bounded) until enough confirmed profiles are found.
export async function listConfirmedRoleProfiles(
  signal: AbortSignal | undefined,
  wanted: number,
  maxPages = 5,
) {
  const limit = 100;
  const confirmed: RoleSummary[] = [];
  let offset = 0;
  let total = 0;
  for (let page = 0; page < maxPages && confirmed.length < wanted; page++) {
    const result = await listRoleProfiles(offset, signal, limit);
    for (const profile of result.items) {
      if (profile.status === "confirmed") confirmed.push(profile);
    }
    offset += result.items.length;
    total = result.pagination.total;
    if (result.items.length === 0 || offset >= total) break;
  }
  // total counts every profile, so an empty list can tell "none yet" from "none confirmed".
  return { items: confirmed, total };
}

// The API only supports pagination. Active filters need the whole list of summaries.
export async function listRoleProfilesForSearch(signal: AbortSignal) {
  const limit = 100;
  const profiles = new Map<string, RoleSummary>();
  let offset = 0;
  let total: number;
  do {
    const page = await listRoleProfiles(offset, signal, limit);
    if (page.items.length === 0) break;
    for (const profile of page.items) profiles.set(profile.id, profile);
    offset += page.items.length;
    total = page.pagination.total;
  } while (offset < total);
  return [...profiles.values()];
}
export async function getRoleProfile(id: string, signal?: AbortSignal) {
  const response = await apiClient.get<unknown>(path(id), { signal });
  return profileEnvelopeSchema.parse(response.data).data;
}
export async function createRoleProfile(rawText: string) {
  const response = await apiClient.post<unknown>(
    "/role-profiles",
    entrySchema.parse({ rawText }),
  );
  return profileEnvelopeSchema.parse(response.data).data;
}
export async function createPDFUpload(file: File, signal: AbortSignal) {
  const response = await apiClient.post<unknown>(
    "/role-profiles/uploads",
    {
      fileName: file.name,
      sizeBytes: file.size,
      contentType: "application/pdf",
    },
    { signal, timeout: 15_000 },
  );
  return uploadEnvelopeSchema.parse(response.data).data;
}
export async function completePDFUpload(id: string, signal: AbortSignal) {
  const response = await apiClient.post<unknown>(
    `/role-profiles/uploads/${encodeURIComponent(id)}/complete`,
    undefined,
    { signal, timeout: 60_000 },
  );
  return profileEnvelopeSchema.parse(response.data).data;
}
export async function getOriginalDocument(id: string) {
  const response = await apiClient.get<unknown>(`${path(id)}/document`, {
    timeout: 15_000,
  });
  const request = documentEnvelopeSchema.parse(response.data).data;
  if (request.Method !== "GET") throw new Error("Invalid document method");
  return request.URL;
}
export async function saveRoleProfile(id: string, review: RoleReview) {
  const response = await apiClient.put<unknown>(
    path(id),
    reviewSchema.parse(review),
  );
  return profileEnvelopeSchema.parse(response.data).data;
}
export async function analyzeRoleProfile(id: string, signal?: AbortSignal) {
  const response = await apiClient.post<unknown>(
    `${path(id)}/analyze`,
    undefined,
    { timeout: 210_000, signal },
  );
  return profileEnvelopeSchema.parse(response.data).data;
}
export async function deleteRoleProfile(id: string) {
  await apiClient.delete(path(id));
}
export async function uploadPDF(
  ticket: UploadTicket,
  file: File,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  await putStorageFile(ticket.request, file, progress, signal);
}
