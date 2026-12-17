import { beforeEach, expect, it, vi } from "vitest";
import { uploadDocument } from "@/features/recruiter/knowledge/api/knowledge";
import {
  mockStoragePut,
  uploadId,
  uploadTicket,
} from "@tests/helpers/storage-upload";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: mocks.post } }));

beforeEach(() => mocks.post.mockReset());

it("declares the file by name, uploads it and adds the upload as a new version", async () => {
  const put = mockStoragePut();
  mocks.post.mockImplementation(async (path: string) =>
    path === "/knowledge-documents/uploads"
      ? uploadTicket()
      : { data: { success: true, data: {} } },
  );
  const file = new File(["# Rules"], "rules.md", { type: "" });

  await uploadDocument(file, "66666666-6666-4666-8666-666666666666").catch(
    () => undefined, // the document schema is not this test's concern
  );

  expect(mocks.post.mock.calls[0]?.slice(0, 2)).toEqual([
    "/knowledge-documents/uploads",
    { file_name: "rules.md", size_bytes: file.size },
  ]);
  expect(put).toHaveBeenCalledWith(expect.objectContaining({ data: file }));
  expect(mocks.post.mock.calls[1]).toEqual([
    "/knowledge-documents",
    {
      upload_id: uploadId,
      file_name: "rules.md",
      replaces: "66666666-6666-4666-8666-666666666666",
    },
  ]);
});
