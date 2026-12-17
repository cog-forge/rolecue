import { z } from "zod";
import { apiClient } from "./client";
import {
  putStorageFile,
  signedStorageRequestSchema,
} from "./signed-storage-request";

// The standard upload (docs/uploads.md): ask the API for a ticket, PUT the file straight to storage,
// then call the feature's complete step with the returned upload id.

const ticketEnvelope = z.object({
  success: z.literal(true),
  data: z.object({ upload_id: z.uuid(), request: signedStorageRequestSchema }),
});

export type UploadOptions = {
  /** Whole percentages of the PUT. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
};

/**
 * Asks ticketPath for a presigned PUT (the body declares the file), uploads the file and returns the
 * upload id. API errors come back as they are; a failed PUT is a StorageUploadError.
 */
export async function uploadToStorage(
  ticketPath: string,
  ticketBody: Record<string, unknown>,
  file: File,
  { onProgress, signal }: UploadOptions = {},
) {
  onProgress?.(0);
  const response = await apiClient.post<unknown>(ticketPath, ticketBody, {
    signal,
    timeout: 15_000,
  });
  const { upload_id, request } = ticketEnvelope.parse(response.data).data;
  await putStorageFile(request, file, onProgress ?? (() => undefined), signal);
  onProgress?.(100);
  return upload_id;
}
