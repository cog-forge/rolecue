import { beforeEach, expect, it, vi } from "vitest";
import { updateMyProfile } from "@/features/profile/api/profile";
import {
  mockStoragePut,
  uploadId,
  uploadTicket,
} from "@tests/helpers/storage-upload";

const mocks = vi.hoisted(() => ({ post: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({
  apiClient: { post: mocks.post, patch: mocks.patch },
}));

beforeEach(() => {
  mocks.post.mockReset();
  mocks.patch.mockReset();
});

// The PATCH is the photo's complete step: it carries the upload id, never the file.
it("uploads the photo to storage, then attaches it with the profile PATCH", async () => {
  const put = mockStoragePut();
  mocks.post.mockResolvedValue(uploadTicket());
  mocks.patch.mockRejectedValue(new Error("stop after the request"));
  const file = new File(["png"], "me.png", { type: "image/png" });
  const onProgress = vi.fn();

  await expect(
    updateMyProfile({
      patch: { full_name: "Nam" },
      photo: { file, onProgress },
    }),
  ).rejects.toThrow("stop after the request");

  expect(mocks.post).toHaveBeenCalledWith(
    "/profile/photo-uploads",
    { content_type: "image/png", size_bytes: file.size },
    expect.anything(),
  );
  expect(put).toHaveBeenCalledWith(expect.objectContaining({ data: file }));
  expect(mocks.patch).toHaveBeenCalledWith(
    "/profile",
    { full_name: "Nam", photo_upload_id: uploadId },
    { timeout: 35_000 },
  );
  expect(onProgress).toHaveBeenLastCalledWith(100);
});
