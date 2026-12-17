import { beforeEach, describe, expect, it, vi } from "vitest";
import axios, { AxiosError, AxiosHeaders } from "axios";
import {
  putStorageFile,
  StorageUploadError,
} from "@/lib/api/signed-storage-request";
import { uploadToStorage } from "@/lib/api/storage-upload";
import { readApiError } from "@/lib/i18n/api-errors";
import {
  storageUrl,
  uploadId,
  uploadTicket,
} from "@tests/helpers/storage-upload";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: mocks.post } }));

const file = new File(["%PDF-1.7"], "jd.pdf", { type: "application/pdf" });
const request = () => uploadTicket().data.data.request;

function storageFailure(status?: number) {
  return new AxiosError(
    "failed",
    status ? "ERR_BAD_RESPONSE" : "ERR_NETWORK",
    undefined,
    undefined,
    status
      ? {
          status,
          statusText: "",
          data: "",
          headers: new AxiosHeaders(),
          config: { headers: new AxiosHeaders() },
        }
      : undefined,
  );
}

beforeEach(() => {
  mocks.post.mockReset();
  vi.useRealTimers();
});

describe("uploadToStorage", () => {
  it("asks for a ticket, PUTs the file without cookies and returns the upload id", async () => {
    mocks.post.mockResolvedValue(uploadTicket());
    const put = vi
      .spyOn(axios, "request")
      .mockImplementation(async (config) => {
        config.onUploadProgress?.({
          loaded: 4,
          total: 8,
          bytes: 4,
          lengthComputable: true,
        });
        return { status: 200 };
      });
    const onProgress = vi.fn();

    const id = await uploadToStorage(
      "/things/uploads",
      { size_bytes: file.size },
      file,
      { onProgress },
    );

    expect(id).toBe(uploadId);
    expect(mocks.post).toHaveBeenCalledWith(
      "/things/uploads",
      { size_bytes: file.size },
      expect.objectContaining({ timeout: 15_000 }),
    );
    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({
        url: storageUrl,
        method: "PUT",
        data: file,
        withCredentials: false,
        headers: { "Content-Type": "application/pdf" },
      }),
    );
    expect(onProgress.mock.calls).toEqual([[0], [50], [100]]);
  });

  it("refuses a ticket that does not match the contract before any PUT", async () => {
    mocks.post.mockResolvedValue({
      data: { success: true, data: { upload_id: "x" } },
    });
    const put = vi.spyOn(axios, "request");
    await expect(
      uploadToStorage("/things/uploads", {}, file),
    ).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
  });
});

describe("putStorageFile", () => {
  it("retries a dropped connection and a storage 5xx, then succeeds", async () => {
    const put = vi
      .spyOn(axios, "request")
      .mockRejectedValueOnce(storageFailure())
      .mockRejectedValueOnce(storageFailure(503))
      .mockResolvedValueOnce({ status: 200 });
    await putStorageFile(request(), file, vi.fn());
    expect(put).toHaveBeenCalledTimes(3);
  });

  it("does not retry a refused signature and reports a storage failure", async () => {
    const put = vi
      .spyOn(axios, "request")
      .mockRejectedValue(storageFailure(403));
    const error = await putStorageFile(request(), file, vi.fn()).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(StorageUploadError);
    expect(put).toHaveBeenCalledTimes(1);
    expect(readApiError(error)).toMatchObject({
      code: "STORAGE_UPLOAD_FAILED",
      network: false,
    });
  });

  it("gives up after its retries", async () => {
    const put = vi.spyOn(axios, "request").mockRejectedValue(storageFailure());
    const error = await putStorageFile(
      request(),
      file,
      vi.fn(),
      undefined,
      1,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StorageUploadError);
    expect(readApiError(error)).toMatchObject({ network: true });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("stops at once when aborted and rethrows the abort", async () => {
    const controller = new AbortController();
    const reason = new Error("aborted");
    const put = vi.spyOn(axios, "request").mockImplementation(async () => {
      controller.abort(reason);
      throw storageFailure();
    });
    await expect(
      putStorageFile(request(), file, vi.fn(), controller.signal),
    ).rejects.not.toBeInstanceOf(StorageUploadError);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("does not retry once the grant expired", async () => {
    const put = vi
      .spyOn(axios, "request")
      .mockRejectedValue(storageFailure(500));
    const expired = {
      ...request(),
      ExpiresAt: new Date(Date.now() - 1000).toISOString(),
    };
    await expect(putStorageFile(expired, file, vi.fn())).rejects.toBeInstanceOf(
      StorageUploadError,
    );
    expect(put).toHaveBeenCalledTimes(1);
  });
});
