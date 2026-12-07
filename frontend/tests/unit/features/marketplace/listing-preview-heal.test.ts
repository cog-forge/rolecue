import { beforeEach, describe, expect, it, vi } from "vitest";
import { avatarId, listingId, ok } from "@tests/fixtures/marketplace";
import { healListingPreview } from "@/features/marketplace/listing-preview-heal";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  getAvatar: vi.fn(),
  render: vi.fn(),
  compose: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({ apiClient: mocks }));
vi.mock("@/lib/api/config", () => ({
  getApiBaseUrl: () => "http://localhost:8080",
}));
vi.mock("@/features/avatar/api/inventory", () => ({
  getAvatar: mocks.getAvatar,
}));
vi.mock("@/features/marketplace/portrait-stage", () => ({
  composeOnStage: mocks.compose,
}));
vi.mock("@/components/avatar-viewer/render-portrait", () => ({
  renderAvatarPortraitBlob: mocks.render,
}));

const access = {
  url: "https://storage.example.test/model",
  method: "GET",
  headers: { Authorization: "x" },
  expires_at: "2026-12-07T10:00:00Z",
};
const webp = () => new Blob(["RIFF"], { type: "image/webp" });
const staged = new Blob(["STAGED"], { type: "image/webp" });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue(ok({ avatar_id: avatarId }));
  mocks.getAvatar.mockResolvedValue({ model_access: access });
  mocks.render.mockResolvedValue(webp());
  mocks.compose.mockImplementation(async () => staged);
  mocks.put.mockResolvedValue({ status: 204, data: "" });
});

describe("healListingPreview", () => {
  it("renders the sellers avatar and saves the portrait", async () => {
    expect(await healListingPreview(listingId)).toBe(true);
    expect(mocks.getAvatar).toHaveBeenCalledWith(avatarId, expect.anything());
    expect(mocks.render).toHaveBeenCalledWith(
      {
        url: access.url,
        method: access.method,
        headers: access.headers,
        expiresAt: access.expires_at,
      },
      expect.anything(),
    );
    expect(mocks.put).toHaveBeenCalledTimes(1);
    expect(mocks.put.mock.calls[0][0]).toBe(
      `/marketplace/my-listings/${listingId}/preview`,
    );
    // The portrait goes on the studio backdrop first, and that is what is saved.
    expect(mocks.compose).toHaveBeenCalledTimes(1);
    expect(mocks.put.mock.calls[0][1]).toBe(staged);
  });
  it.each([
    ["no avatar left", () => mocks.get.mockRejectedValue(new Error("404"))],
    ["no WebGL", () => mocks.render.mockRejectedValue(new Error("webgl"))],
    ["no backdrop", () => mocks.compose.mockRejectedValue(new Error("404"))],
    ["a refused upload", () => mocks.put.mockRejectedValue(new Error("400"))],
  ])("resolves false and never throws on %s", async (_name, fail) => {
    fail();
    await expect(healListingPreview(listingId)).resolves.toBe(false);
  });
  it("shares one run between callers asking for the same listing", async () => {
    const [first, second] = await Promise.all([
      healListingPreview(listingId),
      healListingPreview(listingId),
    ]);
    expect([first, second]).toEqual([true, true]);
    expect(mocks.put).toHaveBeenCalledTimes(1);
  });
  it("renders one listing at a time and can retry a failed one later", async () => {
    let active = 0;
    let peak = 0;
    mocks.render.mockImplementation(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return webp();
    });
    const other = "7f6c1c0e-2e6a-4d3e-9d3a-1f3f0c0b9a11";
    await Promise.all([
      healListingPreview(listingId),
      healListingPreview(other),
    ]);
    expect(peak).toBe(1);
    mocks.put.mockRejectedValueOnce(new Error("503"));
    expect(await healListingPreview(listingId)).toBe(false);
    expect(await healListingPreview(listingId)).toBe(true);
  });
});
