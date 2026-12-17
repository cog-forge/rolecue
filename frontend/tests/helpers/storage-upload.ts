import axios from "axios";
import { vi } from "vitest";

// Test doubles for the standard presigned upload (src/lib/api/storage-upload.ts).

export const uploadId = "55555555-5555-4555-8555-555555555555";
export const storageUrl = "https://storage.example.test/put";

/** The API answer to a ticket request. */
export function uploadTicket(id = uploadId) {
  return {
    data: {
      success: true,
      data: {
        upload_id: id,
        request: {
          URL: storageUrl,
          Method: "PUT" as const,
          Headers: { "Content-Type": "application/pdf" },
          ExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        },
      },
    },
  };
}

/** Replaces the PUT to storage; it reports half the bytes sent, then succeeds. */
export function mockStoragePut() {
  return vi.spyOn(axios, "request").mockImplementation(async (config) => {
    config.onUploadProgress?.({
      loaded: 1,
      total: 2,
      bytes: 1,
      lengthComputable: true,
    });
    return { status: 200 };
  });
}
