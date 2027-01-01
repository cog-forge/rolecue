import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { renderWithIntl } from "@tests/helpers/intl";
import { RoleProfileLibrary } from "@/features/role-profile/components/role-profile-library";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Cand",
    email: "cand@example.com",
    role: "candidate" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, delete: vi.fn() },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

const item = (over: Record<string, unknown> = {}) => ({
  id: "22222222-2222-4222-8222-222222222222",
  title: "Senior Backend Engineer (Go)",
  seniorityLevel: "senior",
  status: "review",
  createdAt: "2026-10-10T00:00:00Z",
  ...over,
});
const list = (items: unknown[]) => ({
  data: {
    success: true,
    data: { items, pagination: { limit: 20, offset: 0, total: items.length } },
  },
});

function renderLibrary(locale: "en" | "vi") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <RoleProfileLibrary />
    </QueryClientProvider>,
    { locale },
  );
}

describe("RoleProfileLibrary in Vietnamese", () => {
  beforeEach(() => {
    mocks.get.mockReset();
  });

  it("translates the chrome and maps enums, but keeps the title as stored", async () => {
    mocks.get.mockResolvedValue(
      list([
        item(),
        item({
          id: "33333333-3333-4333-8333-333333333333",
          title: "Mystery",
          seniorityLevel: null,
        }),
      ]),
    );
    renderLibrary("vi");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Hồ sơ vị trí" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Thêm hồ sơ vị trí" }),
    ).toBeInTheDocument();
    const cards = await screen.findByRole("list", { name: "Hồ sơ vị trí" });
    expect(within(cards).getAllByText("Cần xem lại")).toHaveLength(2);
    expect(within(cards).getByText("Senior")).toBeInTheDocument();
    expect(within(cards).getByText("Cần xem lại cấp bậc")).toBeInTheDocument();
    expect(within(cards).getAllByText("10 thg 10, 2026")).toHaveLength(2);
    expect(
      within(cards).getByRole("link", { name: "Xem lại: Mystery" }),
    ).toHaveAttribute(
      "href",
      "/role-profiles/33333333-3333-4333-8333-333333333333",
    );
    // User-entered data is rendered exactly as stored.
    expect(
      screen.getByText("Senior Backend Engineer (Go)"),
    ).toBeInTheDocument();
    const deleteBtn = screen.getByRole("button", {
      name: "Xóa Senior Backend Engineer (Go)",
    });
    expect(deleteBtn).toBeInTheDocument();
    expect(deleteBtn).toHaveAttribute(
      "title",
      "Xóa Senior Backend Engineer (Go)",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Xóa Senior Backend Engineer (Go)" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Xóa hồ sơ vị trí này?"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Xóa “Senior Backend Engineer (Go)” khỏi danh sách hồ sơ vị trí? Nếu bạn đã luyện tập với hồ sơ này, lịch sử phỏng vấn và báo cáo vẫn được giữ. Thao tác này không thể hoàn tác.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Giữ hồ sơ" }),
    ).toBeInTheDocument();
  });

  it("shows the translated empty state", async () => {
    mocks.get.mockResolvedValue(list([]));
    renderLibrary("vi");
    expect(
      await screen.findByRole("heading", {
        name: "Chưa có hồ sơ vị trí",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Thêm hồ sơ vị trí" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Tạo hồ sơ vị trí đầu tiên" }),
    ).toHaveAttribute("href", "/role-profiles/new");
  });

  it("keeps the English wording in English", async () => {
    mocks.get.mockResolvedValue(list([]));
    renderLibrary("en");
    expect(
      await screen.findByRole("heading", {
        name: "No Role Profiles yet",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Add Role Profile" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Create your first Role Profile" }),
    ).toHaveAttribute("href", "/role-profiles/new");
  });

  it("finds a role beyond the first API page using an unaccented title", async () => {
    const first = item();
    const last = item({
      id: "33333333-3333-4333-8333-333333333333",
      title: "Kỹ sư dữ liệu",
      status: "analyzing",
    });
    mocks.get.mockImplementation(
      (_, { params }: { params: { limit: number; offset: number } }) => ({
        data: {
          success: true,
          data: {
            items: params.offset > 0 ? [last] : [first],
            pagination: { ...params, total: 2 },
          },
        },
      }),
    );
    renderLibrary("vi");
    await screen.findByRole("link", { name: /^Senior Backend Engineer/ });

    const input = screen.getByRole("searchbox", {
      name: "Tìm hồ sơ theo tên vị trí",
    });
    fireEvent.change(input, { target: { value: "KY SU DU LIEU" } });
    const match = await screen.findByRole("link", { name: /^Kỹ sư dữ liệu/ });
    expect(match).toBeInTheDocument();
    expect(screen.getByText("1 hồ sơ phù hợp")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenLastCalledWith(
      "/role-profiles",
      expect.objectContaining({ params: { limit: 100, offset: 1 } }),
    );

    fireEvent.change(input, { target: { value: "absent" } });
    expect(
      screen.getByRole("heading", { name: "Không tìm thấy hồ sơ phù hợp" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Xóa bộ lọc" })[0]);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("");
    expect(
      screen.getByRole("link", { name: /^Senior Backend Engineer/ }),
    ).toBeInTheDocument();
  });

  it("shows a translated message for a coded failure, never the server text", async () => {
    const config = { headers: new AxiosHeaders() };
    const failure = new AxiosError(
      "boom",
      "ERR_BAD_RESPONSE",
      undefined,
      undefined,
      {
        status: 502,
        statusText: "Bad Gateway",
        headers: new AxiosHeaders(),
        config,
        data: {
          success: false,
          error: { code: "EXTRACTION_FAILED", message: "Server English text" },
        },
      },
    );
    mocks.get.mockRejectedValue(failure);
    renderLibrary("vi");
    expect(
      await screen.findByText(
        "Phân tích không thành công. Hãy thử lại với bản nháp đã lưu.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Server English text")).not.toBeInTheDocument();
  });
});
