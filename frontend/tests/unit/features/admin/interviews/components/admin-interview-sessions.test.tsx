import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminInterviewSessions } from "@/features/admin/interviews/components/admin-interview-sessions";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  user: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "admin" },
}));

// Next keeps useSearchParams in step with pushState; this does the same.
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const listeners = new Set<() => void>();
  const push = window.history.pushState.bind(window.history);
  window.history.pushState = (...args) => {
    push(...args);
    listeners.forEach((listener) => listener());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(subscribe, () => window.location.search),
      ),
  };
});
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: async (_url: string, options: { params?: unknown }) => ({
      data: { success: true, data: await mocks.list(options.params) },
    }),
  },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

const interviewId = "11111111-1111-4111-8111-111111111111";
const candidateId = "22222222-2222-4222-8222-222222222222";
const postingId = "33333333-3333-4333-8333-333333333333";

const recruitmentRow = {
  id: interviewId,
  type: "recruitment",
  owner: {
    id: candidateId,
    name: "Alex Candidate",
    email: "alex@example.com",
  },
  job_posting: { id: postingId, title: "Backend Engineer" },
  score: 82,
  has_report: true,
  has_recording: true,
};
const practiceRow = {
  id: "44444444-4444-4444-8444-444444444444",
  type: "practice",
  owner: {
    id: "55555555-5555-4555-8555-555555555555",
    name: "",
    email: "sam@example.com",
  },
  job_posting: null,
  score: null,
  has_report: false,
  has_recording: false,
};

function page(
  items: unknown[] = [recruitmentRow, practiceRow],
  total = items.length,
  pageNumber = 1,
) {
  return { items, total, page: pageNumber, page_size: 20 };
}

function apiError(status: number, code: string) {
  return Object.assign(new Error(code), {
    isAxiosError: true,
    response: {
      status,
      data: { success: false, error: { code, message: code } },
    },
  });
}

function renderScreen(locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <AdminInterviewSessions />
    </QueryClientProvider>,
    { locale },
  );
}

describe("AdminInterviewSessions", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/admin/interviews");
    mocks.list.mockReset();
    mocks.list.mockResolvedValue(page());
  });

  it("lists operational metadata for each interview with a detail link and no ID", async () => {
    const { container } = renderScreen();
    const table = await screen.findByRole("table", {
      name: "Interview sessions",
    });
    const recruitment = within(table).getByRole("row", {
      name: /Alex Candidate/,
    });
    expect(within(recruitment).getByText("alex@example.com")).toBeVisible();
    expect(within(recruitment).getByText("Recruitment")).toBeVisible();
    expect(within(recruitment).getByText("Backend Engineer")).toBeVisible();
    expect(within(recruitment).getByText("82")).toBeVisible();
    expect(within(recruitment).getByText("Available")).toBeVisible();
    expect(within(recruitment).getByText("Recorded")).toBeVisible();
    const detailLink = within(recruitment).getByRole("link", {
      name: "View details for the interview of Alex Candidate",
    });
    expect(detailLink).toHaveAttribute(
      "href",
      `/admin/interviews/${interviewId}`,
    );
    expect(detailLink).toHaveTextContent("Details");

    const practice = within(table).getByRole("row", {
      name: /sam@example.com/,
    });
    expect(within(practice).getByText("Practice")).toBeVisible();
    expect(within(practice).getByText("No job posting")).toBeVisible();
    expect(within(practice).getByText("Not scored")).toBeVisible();
    expect(within(practice).getByText("Not recorded")).toBeVisible();
    expect(screen.getByText("2 interview sessions")).toBeVisible();
    for (const id of [interviewId, candidateId, postingId]) {
      expect(container).not.toHaveTextContent(id);
    }
  });

  it("never offers a recording, transcript, edit or delete action", async () => {
    renderScreen();
    await screen.findByRole("table", { name: "Interview sessions" });

    expect(
      screen.queryByRole("button", { name: /edit|delete|remove|download/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /recording|transcript|audio|video/i }),
    ).not.toBeInTheDocument();
  });

  it("filters by type with the dropdown above the table", async () => {
    renderScreen();
    await screen.findByRole("table", { name: "Interview sessions" });
    const trigger = screen.getByRole("button", {
      name: "Interview type: All",
    });
    expect(trigger).toHaveTextContent("All");

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    expect(screen.getByRole("menuitemradio", { name: "All" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Recruitment" }));

    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        type: "recruitment",
      }),
    );
    expect(
      await screen.findByText("2 matching interview sessions"),
    ).toBeVisible();
    const recruitmentTrigger = screen.getByRole("button", {
      name: "Interview type: Recruitment",
    });
    expect(recruitmentTrigger).toHaveTextContent("Recruitment");

    fireEvent.pointerDown(recruitmentTrigger, { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole("menuitemradio", { name: "All" }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({ page: 1, page_size: 20 }),
    );
  });

  it("filters by the owner or Job Posting picked in a row, and removes the filter", async () => {
    renderScreen();
    const table = await screen.findByRole("table", {
      name: "Interview sessions",
    });

    fireEvent.click(
      within(table).getByRole("button", {
        name: "Show only sessions of Alex Candidate",
      }),
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        candidate_id: candidateId,
      }),
    );
    expect(
      await screen.findByText("Owner: Alex Candidate"),
    ).toBeInTheDocument();

    fireEvent.click(
      within(
        await screen.findByRole("table", { name: "Interview sessions" }),
      ).getByRole("button", {
        name: "Show only sessions for Backend Engineer",
      }),
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        candidate_id: candidateId,
        job_posting_id: postingId,
      }),
    );
    expect(
      await screen.findByText("Job posting: Backend Engineer"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Remove the owner filter" }),
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        job_posting_id: postingId,
      }),
    );
  });

  it("opens the type dropdown from the keyboard", async () => {
    renderScreen();
    await screen.findByRole("table", { name: "Interview sessions" });

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Interview type: All" }),
      { key: "Enter" },
    );
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Practice" }));

    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        type: "practice",
      }),
    );
    expect(
      screen.getByRole("button", { name: "Interview type: Practice" }),
    ).toBeVisible();
  });

  it("pages forward and requests the next page", async () => {
    mocks.list.mockImplementation(async (params: { page: number }) =>
      params.page === 1
        ? page([recruitmentRow], 25, 1)
        : page([practiceRow], 25, 2),
    );
    renderScreen();
    await screen.findByRole("table", { name: "Interview sessions" });

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
      ),
    );
    expect(await screen.findByText("sam@example.com")).toBeVisible();
  });

  it("shows the empty state, and the filtered empty state with a reset action", async () => {
    mocks.list.mockResolvedValue(page([], 0));
    renderScreen();

    expect(await screen.findByText("No interview sessions yet")).toBeVisible();

    const trigger = screen.getByRole("button", {
      name: "Interview type: All",
    });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Practice" }));

    expect(
      await screen.findByText("No matching interview sessions"),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({ page: 1, page_size: 20 }),
    );
  });

  it("shows a loading state while the first request is pending", () => {
    mocks.list.mockReturnValue(new Promise(() => {}));
    renderScreen();

    expect(
      screen.getByRole("status", { name: "Loading interview sessions" }),
    ).toBeInTheDocument();
  });

  it("shows an error state that retries the request", async () => {
    mocks.list.mockRejectedValueOnce(apiError(500, "INTERNAL"));
    renderScreen();

    expect(
      await screen.findByText(
        "Unable to load interview sessions. Please try again.",
      ),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("2 interview sessions")).toBeVisible();
  });

  it("hides interview data and offers an access check when admin access is refused", async () => {
    mocks.list.mockRejectedValue(apiError(403, "FORBIDDEN"));
    renderScreen();

    expect(
      await screen.findByRole("heading", {
        name: "Administrator access required",
      }),
    ).toBeVisible();
    expect(
      screen.getByText(/We couldn.t confirm your administrator access/),
    ).toBeVisible();
    expect(
      screen.queryByRole("table", { name: "Interview sessions" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Interview type:/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry access check" }),
    ).toBeVisible();
  });

  it("renders the list screen in Vietnamese, leaving names and titles as stored", async () => {
    renderScreen("vi");

    const table = await screen.findByRole("table", {
      name: "Phiên phỏng vấn",
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "Phiên phỏng vấn" }),
    ).toBeVisible();
    const recruitment = within(table).getByRole("row", {
      name: /Alex Candidate/,
    });
    expect(within(recruitment).getByText("Tuyển dụng")).toBeVisible();
    expect(within(recruitment).getByText("Backend Engineer")).toBeVisible();
    expect(within(recruitment).getByText("Có sẵn")).toBeVisible();
    expect(
      within(recruitment).getByRole("link", {
        name: "Xem chi tiết phiên phỏng vấn của Alex Candidate",
      }),
    ).toBeVisible();
    const practice = within(table).getByRole("row", {
      name: /sam@example.com/,
    });
    expect(within(practice).getByText("Không có tin tuyển dụng")).toBeVisible();
    expect(within(practice).getByText("Chưa có tên")).toBeVisible();
    expect(screen.getByText("2 phiên phỏng vấn")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Loại phỏng vấn: Tất cả" }),
    ).toBeVisible();
  });
});

describe("admin interview filters in the URL", () => {
  it("reads them back after a reload and names the owner from the rows", async () => {
    window.history.replaceState(
      null,
      "",
      `/admin/interviews?type=recruitment&candidate=${candidateId}&page=2`,
    );
    mocks.list.mockResolvedValue(page([recruitmentRow], 30, 2));
    renderScreen();
    await screen.findByText("Owner: Alex Candidate");
    expect(mocks.list).toHaveBeenCalledWith({
      page: 2,
      page_size: 20,
      type: "recruitment",
      candidate_id: candidateId,
    });
  });
});
