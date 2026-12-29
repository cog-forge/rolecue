import { beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";
import {
  deleteAvatar,
  inventoryFailure,
  listAvatars,
  purchaseSlots,
  uploadVrmAvatar,
  vrmRefusalReason,
} from "@/features/avatar/api/inventory";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({ apiClient: mocks }));
const upload = vi.hoisted(() => ({ uploadToStorage: vi.fn() }));
vi.mock("@/lib/api/storage-upload", () => upload);

function apiError(status: number, data?: unknown) {
  return new AxiosError(
    "Request failed",
    "ERR_BAD_RESPONSE",
    undefined,
    undefined,
    {
      status,
      statusText: "",
      data,
      headers: {},
      config: { headers: new AxiosHeaders() },
    },
  );
}
const envelope = (code: string) => ({
  success: false,
  error: { code, message: "backend message" },
});
const summary = { capacity: 4, used: 3, available: 1, is_full: false };

beforeEach(() => vi.clearAllMocks());

describe("inventoryFailure", () => {
  it.each([
    ["create", 409, "INVENTORY_FULL"],
    ["create", 422, "AVATAR_SOURCE_UNSUPPORTED"],
    ["create", 503, "AVATAR_CONVERTER_UNAVAILABLE"],
    ["create", 504, "AVATAR_CONVERSION_TIMEOUT"],
    ["purchase", 422, "INSUFFICIENT_BALANCE"],
    ["delete", 409, "AVATAR_IN_USE"],
    ["delete", 404, "AVATAR_NOT_FOUND"],
  ] as const)("confirms %s failure %s %s", (operation, status, code) => {
    expect(
      inventoryFailure(apiError(status, envelope(code)), operation),
    ).toEqual({
      confirmed: true,
      code,
      denied: false,
    });
  });

  it("treats access errors as confirmed and denied", () => {
    expect(
      inventoryFailure(apiError(403, envelope("FORBIDDEN")), "create"),
    ).toEqual({
      confirmed: true,
      code: "FORBIDDEN",
      denied: true,
    });
  });

  it.each([
    ["a dropped connection", new AxiosError("Network Error", "ERR_NETWORK")],
    [
      "a proxy error without an envelope",
      apiError(502, "<html>Bad gateway</html>"),
    ],
    [
      "an internal error that may follow a commit",
      apiError(500, envelope("INTERNAL_ERROR")),
    ],
    ["a code from another operation", apiError(409, envelope("AVATAR_IN_USE"))],
    ["a 2xx body that fails validation", new Error("ZodError")],
  ])("reports an unknown outcome for %s", (_, error) => {
    expect(inventoryFailure(error, "create")).toEqual({
      confirmed: false,
      denied: false,
    });
  });
});

describe("purchaseSlots", () => {
  it("returns the summary and balance from a 200", async () => {
    mocks.post.mockResolvedValue({
      status: 200,
      data: { success: true, data: { ...summary, balance: 7 } },
    });
    await expect(purchaseSlots(2, "attempt-1")).resolves.toEqual({
      ...summary,
      balance: 7,
    });
    expect(mocks.post).toHaveBeenCalledWith(
      "/inventory/purchase",
      { amount: 2 },
      { headers: { "Idempotency-Key": "attempt-1" } },
    );
  });

  it("never reports an empty 204 as a purchase", async () => {
    mocks.post.mockResolvedValue({ status: 204, data: "" });
    await expect(purchaseSlots(1, "attempt-1")).rejects.toThrow();
  });

  it("never sends a non-positive or non-integer amount", async () => {
    await expect(purchaseSlots(0, "attempt-1")).rejects.toThrow();
    await expect(purchaseSlots(-1, "attempt-1")).rejects.toThrow();
    expect(mocks.post).not.toHaveBeenCalled();
  });
});

describe("inventory requests", () => {
  it("pages the list without unsupported parameters", async () => {
    mocks.get.mockResolvedValue({
      data: {
        success: true,
        data: { items: [], pagination: { limit: 12, offset: 12, total: 13 } },
      },
    });
    await listAvatars(2);
    expect(mocks.get).toHaveBeenCalledWith("/inventory/avatars", {
      params: { limit: 12, offset: 12 },
      signal: undefined,
    });
  });

  it("deletes with no body and requires the 204", async () => {
    mocks.delete.mockResolvedValue({ status: 204, data: "" });
    await deleteAvatar("11111111-1111-4111-8111-111111111111");
    expect(mocks.delete).toHaveBeenCalledWith(
      "/inventory/avatars/11111111-1111-4111-8111-111111111111",
    );
    mocks.delete.mockResolvedValue({ status: 200, data: {} });
    await expect(deleteAvatar("x")).rejects.toThrow();
  });
});

describe("uploadVrmAvatar", () => {
  const avatar = {
    id: "7f3c1d52-9a41-4f43-bd36-0d2a8d8c3c11",
    name: "Mia",
    personality: "Calm",
    source: "uploaded",
    created_at: "2026-12-17T10:00:00Z",
    updated_at: "2026-12-17T10:00:00Z",
  };
  const file = new File(["glTF"], "mia.vrm");

  it("sends the file straight to storage, then completes with the details", async () => {
    upload.uploadToStorage.mockResolvedValue("upload-1");
    mocks.post.mockResolvedValue({
      status: 201,
      data: { success: true, data: avatar },
    });
    const onUploaded = vi.fn();
    const created = await uploadVrmAvatar(
      file,
      { name: " Mia ", personality: "Calm", rights_confirmed: true },
      { onUploaded },
    );
    expect(upload.uploadToStorage).toHaveBeenCalledWith(
      "/inventory/avatars/vrm-uploads",
      { content_type: "model/gltf-binary", size_bytes: file.size },
      file,
      expect.any(Object),
    );
    expect(mocks.post).toHaveBeenCalledWith(
      "/inventory/avatars/vrm-uploads/upload-1/complete",
      { name: "Mia", personality: "Calm", rights_confirmed: true },
      expect.objectContaining({ timeout: 0 }),
    );
    expect(onUploaded).toHaveBeenCalledOnce();
    expect(created.source).toBe("uploaded");
  });

  it("does not complete an upload that failed", async () => {
    upload.uploadToStorage.mockRejectedValue(new Error("PUT failed"));
    await expect(
      uploadVrmAvatar(file, {
        name: "Mia",
        personality: "Calm",
        rights_confirmed: true,
      }),
    ).rejects.toThrow("PUT failed");
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("sends nothing at all until the owner has confirmed the rights", async () => {
    await expect(
      uploadVrmAvatar(file, {
        name: "Mia",
        personality: "Calm",
        rights_confirmed: false,
      }),
    ).rejects.toThrow();
    expect(upload.uploadToStorage).not.toHaveBeenCalled();
    expect(mocks.post).not.toHaveBeenCalled();
  });
});

describe("vrmRefusalReason", () => {
  it("reads why the API refused the model", () => {
    const refusal = {
      success: false,
      error: {
        code: "AVATAR_VRM_INVALID",
        message: "x",
        details: { reason: "vrm0_unsupported" },
      },
    };
    expect(vrmRefusalReason(apiError(422, refusal))).toBe("vrm0_unsupported");
  });

  it("is null for any other failure", () => {
    expect(vrmRefusalReason(apiError(409, envelope("INVENTORY_FULL")))).toBe(
      null,
    );
    expect(vrmRefusalReason(new Error("boom"))).toBe(null);
  });
});

describe("a refused VRM is a confirmed failure", () => {
  it("lets the screen offer another file instead of an unknown outcome", () => {
    expect(
      inventoryFailure(apiError(422, envelope("AVATAR_VRM_INVALID")), "create"),
    ).toEqual({ confirmed: true, code: "AVATAR_VRM_INVALID", denied: false });
  });
});
