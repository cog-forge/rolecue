import axios, { isAxiosError } from "axios";
import { z } from "zod";

export const signedStorageRequestSchema = z
  .object({
    URL: z
      .url()
      .refine((value) => ["http:", "https:"].includes(new URL(value).protocol)),
    Method: z.enum(["PUT", "GET"]),
    Headers: z.record(z.string(), z.string()),
    ExpiresAt: z.string(),
  })
  .strict();

export type SignedStorageRequest = z.infer<typeof signedStorageRequestSchema>;

/** The PUT to storage failed after its retries. readApiError maps it to STORAGE_UPLOAD_FAILED. */
export class StorageUploadError extends Error {
  readonly code = "STORAGE_UPLOAD_FAILED";
  constructor(
    readonly network: boolean,
    options?: { cause?: unknown },
  ) {
    super("The file could not be uploaded to storage.", options);
    this.name = "StorageUploadError";
  }
}

const DEFAULT_RETRIES = 2;

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/**
 * PUTs a file with a presigned request. A dropped connection or a storage 5xx is retried while the
 * grant is valid; a 4xx (expired or refused signature) is not. Aborting stops at once and rethrows
 * the abort.
 */
export async function putStorageFile(
  request: SignedStorageRequest,
  file: Blob,
  progress: (percent: number) => void,
  signal?: AbortSignal,
  retries = DEFAULT_RETRIES,
) {
  if (request.Method !== "PUT") throw new Error("Invalid upload method");

  for (let attempt = 0; ; attempt++) {
    try {
      // Signed storage URLs use a separate transport from the authenticated API.
      await axios.request({
        url: request.URL,
        method: "PUT",
        headers: request.Headers,
        data: file,
        withCredentials: false,
        signal,
        timeout: 120_000,
        onUploadProgress: (event) =>
          progress(
            Math.min(
              100,
              Math.round(
                (event.loaded / (event.total || file.size || 1)) * 100,
              ),
            ),
          ),
      });
      return;
    } catch (cause) {
      if (signal?.aborted || axios.isCancel(cause)) throw cause;
      const status = isAxiosError(cause) ? cause.response?.status : undefined;
      const retryable = status === undefined || status >= 500;
      const expired = Date.parse(request.ExpiresAt) <= Date.now();
      if (!retryable || expired || attempt >= retries)
        throw new StorageUploadError(status === undefined, { cause });
      progress(0);
      await wait(500 * (attempt + 1), signal);
    }
  }
}
