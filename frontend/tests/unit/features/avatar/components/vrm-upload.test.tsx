import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VrmUpload } from "@/features/avatar/components/vrm-upload";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  upload: vi.fn(),
  user: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "candidate" },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, post: mocks.post },
}));
vi.mock("@/lib/api/storage-upload", () => ({
  uploadToStorage: mocks.upload,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("@/components/avatar-viewer/avatar-viewer", () => ({
  AvatarViewer: ({ label }: { label: string }) => <div>{label}</div>,
}));

// A binary glTF whose JSON chunk is all the browser reads before the upload.
function vrmFile(avatarPermission: string) {
  const json = new TextEncoder().encode(
    JSON.stringify({
      asset: { version: "2.0" },
      extensions: {
        VRMC_vrm: {
          specVersion: "1.0",
          meta: {
            name: "Mia",
            authors: ["Ann"],
            licenseUrl: "https://vrm.dev/licenses/1.0/",
            avatarPermission,
          },
          expressions: { preset: { aa: {}, ih: {}, ou: {}, ee: {}, oh: {} } },
        },
      },
    }),
  );
  const padded = Math.ceil(json.length / 4) * 4;
  const bytes = new Uint8Array(20 + padded).fill(0x20);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, padded, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(json, 20);
  return new File([bytes], "mia.vrm");
}

const avatar = {
  id: "7f3c1d52-9a41-4f43-bd36-0d2a8d8c3c11",
  name: "Mia",
  source: "uploaded",
  created_at: "2026-12-18T10:00:00Z",
  updated_at: "2026-12-18T10:00:00Z",
};

async function openDetails(
  avatarPermission: string,
  locale: "en" | "vi" = "en",
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <VrmUpload />
    </QueryClientProvider>,
    { locale },
  );
  const input = await waitFor(() => {
    const found = document.getElementById("vrm-file");
    if (!found) throw new Error("file input not rendered");
    return found;
  });
  fireEvent.change(input, { target: { files: [vrmFile(avatarPermission)] } });
  await screen.findByRole("form");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({
    data: {
      success: true,
      data: { capacity: 3, used: 1, available: 2, is_full: false },
    },
  });
  mocks.upload.mockResolvedValue("upload-1");
  mocks.post.mockResolvedValue({
    status: 201,
    data: { success: true, data: avatar },
  });
});

describe("VRM upload rights confirmation", () => {
  it("asks for the right to use the model and refuses to save without it", async () => {
    await openDetails("everyone");
    const box = screen.getByRole("checkbox", {
      name: "I have the right to use this model.",
    });
    expect(box).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByText(/licence lets only its author/)).toBeNull();

    fireEvent.change(screen.getByLabelText("Avatar name"), {
      target: { value: "Mia" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save avatar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Confirm this before saving.",
    );
    // Nothing is sent to storage before the box is ticked.
    expect(mocks.upload).not.toHaveBeenCalled();

    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save avatar" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledOnce());
    expect(mocks.post).toHaveBeenCalledWith(
      "/inventory/avatars/vrm-uploads/upload-1/complete",
      {
        name: "Mia",
        rights_confirmed: true,
      },
      expect.anything(),
    );
  });

  it("asks for authorship, and shows the licence line, when the model is for its author only", async () => {
    await openDetails("onlyAuthor");
    expect(
      screen.getByRole("checkbox", { name: "I am the author of this model." }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", {
        name: "I have the right to use this model.",
      }),
    ).toBeNull();
    expect(
      screen.getByText("This model's licence lets only its author use it."),
    ).toBeInTheDocument();
    // The upload is not blocked: the same form still saves.
    expect(screen.getByRole("button", { name: "Save avatar" })).toBeEnabled();
  });

  it("is translated", async () => {
    await openDetails("onlyAuthor", "vi");
    expect(
      screen.getByRole("checkbox", {
        name: "Tôi là tác giả của mô hình này.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Giấy phép của mô hình này chỉ cho phép tác giả của nó sử dụng.",
      ),
    ).toBeInTheDocument();
  });
});

describe("VRM upload name", () => {
  it("asks only for a name and refuses to save without one", async () => {
    await openDetails("everyone");
    expect(screen.getAllByRole("textbox")).toEqual([
      screen.getByLabelText("Avatar name"),
    ]);
    fireEvent.change(screen.getByLabelText("Avatar name"), {
      target: { value: " " },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "I have the right to use this model.",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save avatar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Name is required.",
    );
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});
