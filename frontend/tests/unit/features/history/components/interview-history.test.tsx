import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { InterviewHistory } from "@/features/history/components/interview-history";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  push: vi.fn(),
  search: new URLSearchParams(),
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
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => mocks.search,
}));

const APPLICATION = "66666666-6666-4666-8666-666666666666";

const practice = (i: number, over: Record<string, unknown> = {}) => ({
  id: `44444444-4444-4444-8444-${String(i).padStart(12, "0")}`,
  type: "practice",
  started_at: "2026-10-20T08:00:00Z",
  completed_at: "2026-10-20T08:30:00Z",
  evaluation_status: "completed",
  status: "completed",
  score: 72,
  role_profile_title: `Practice role ${i}`,
  job_posting_title: null,
  application_id: null,
  ...over,
});

const envelope = (items: unknown[], total = items.length, page = 1) => ({
  data: {
    success: true,
    data: { items, total, page, page_size: 20 },
  },
});

function failure(status: number, code = "INTERNAL_ERROR") {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message: "server says" } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

function renderHistory(locale: "en" | "vi" = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <InterviewHistory />
    </QueryClientProvider>,
    { locale },
  );
}

beforeEach(() => {
  vi.spyOn(window.history, "pushState").mockImplementation(mocks.push);
  vi.clearAllMocks();
  mocks.get.mockReset();
  mocks.search = new URLSearchParams();
});

describe("InterviewHistory", () => {
  it("shows Vietnamese labels and preserves stored interview content", async () => {
    mocks.get.mockResolvedValue(envelope([practice(1)]));
    renderHistory("vi");
    expect(
      screen.getByRole("heading", { name: "Lịch sử phỏng vấn" }),
    ).toBeInTheDocument();
    const table = await screen.findByRole("group", {
      name: "Các buổi phỏng vấn của bạn",
    });
    expect(table).toHaveTextContent("Practice role 1");
    expect(table).toHaveTextContent("72,00 / 100");
    expect(within(table).getByText("Luyện tập")).toBeInTheDocument();
    expect(within(table).queryByRole("heading")).toBeNull();
  });

  it("renders interviews across different days as a single flat list with date and time", async () => {
    mocks.get.mockResolvedValue(
      envelope([
        practice(1, { started_at: new Date().toISOString() }),
        practice(2, { started_at: "2026-10-20T08:00:00Z" }),
      ]),
    );
    renderHistory();
    const table = await screen.findByRole("group", { name: "Your interviews" });
    expect(within(table).queryByRole("heading")).toBeNull();
    expect(within(table).getAllByRole("list")).toHaveLength(1);
    expect(within(table).getAllByRole("listitem")).toHaveLength(2);
  });
  it("shows a loading state, then each interview with its status and score", async () => {
    mocks.get.mockResolvedValue(
      envelope([
        practice(1),
        practice(2, {
          status: "in_progress",
          evaluation_status: "pending",
          completed_at: null,
          score: null,
        }),
        practice(3, { score: 62.5, score_outcome: "partial" }),
        practice(4, { score: null, score_outcome: "withheld" }),
      ]),
    );
    renderHistory();
    expect(screen.getByRole("status")).toHaveAccessibleName(
      /loading your interview history/i,
    );

    const table = await screen.findByRole("group", { name: "Your interviews" });
    const rows = within(table).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    // Two decimals (KAN-335), and a withheld overall says so instead of "no score yet".
    expect(rows[2]).toHaveTextContent("62.50 / 100");
    expect(rows[3]).toHaveTextContent("No overall score");
    expect(rows[0]).toHaveTextContent("72.00 / 100");
    expect(rows[1]).toHaveTextContent("In progress");
    expect(
      screen.getByRole("link", { name: "Open the report of Practice role 1" }),
    ).toHaveAttribute("href", `/reports/${practice(1).id}`);
    expect(await screen.findByText("4 interviews")).toBeInTheDocument();

    expect(mocks.get).toHaveBeenCalledWith("/interviews", {
      params: { page: 1, page_size: 20 },
      signal: expect.any(AbortSignal),
    });
  });

  it("sends the type filter from the URL and marks the active tab", async () => {
    mocks.search = new URLSearchParams("type=recruitment");
    mocks.get.mockResolvedValue(envelope([]));
    renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "You have no recruitment interviews yet.",
      }),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("/interviews", {
      params: { type: "recruitment", page: 1, page_size: 20 },
      signal: expect.any(AbortSignal),
    });
    const trigger = screen.getByRole("button", {
      name: /Recruitment/,
    });
    expect(trigger).toHaveTextContent("Recruitment");
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    expect(
      screen.getByRole("menuitemradio", { name: "Recruitment" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("menuitemradio", { name: "Practice" }),
    ).toHaveAttribute("aria-checked", "false");
  });

  it("changes the type through the URL and goes back to the first page", async () => {
    mocks.search = new URLSearchParams("type=practice&page=3");
    mocks.get.mockResolvedValue(envelope([practice(1)], 45, 3));
    renderHistory();
    await screen.findByRole("group", { name: "Your interviews" });
    const trigger = screen.getByRole("button", { name: /Practice/ });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Recruitment" }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      null,
      "",
      "/history?type=recruitment",
    );
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: "All interviews" }),
    );
    expect(mocks.push).toHaveBeenLastCalledWith(null, "", "/history");
  });

  it("links a recruitment row to its Application and never shows its score", async () => {
    mocks.get.mockResolvedValue(
      envelope([
        practice(1, {
          type: "recruitment",
          role_profile_title: "Role profile",
          job_posting_title: "Backend Engineer, Hanoi",
          application_id: APPLICATION,
        }),
      ]),
    );
    renderHistory();
    expect(
      await screen.findByRole("link", { name: /Backend Engineer, Hanoi/ }),
    ).toHaveAttribute("href", `/reports/${practice(1).id}`);
    expect(
      screen.getByRole("link", { name: "View application" }),
    ).toHaveAttribute("href", `/applications/${APPLICATION}`);
    expect(
      screen.getByText("Recruitment", { selector: "[data-slot=badge]" }),
    ).toBeInTheDocument();
    // practice(1) carries score 72: a recruitment score must not reach the screen.
    expect(screen.queryByText("72.00 / 100")).not.toBeInTheDocument();
    expect(screen.queryByText("No score yet")).not.toBeInTheDocument();
  });

  it("says when a recruitment interview ended because time ran out", async () => {
    mocks.get.mockResolvedValue(
      envelope([
        practice(1, {
          type: "recruitment",
          job_posting_title: "Backend Engineer, Hanoi",
          application_id: APPLICATION,
          end_reason: "timed_out",
        }),
        practice(2, { end_reason: "completed" }),
      ]),
    );
    renderHistory();
    const notes = await screen.findAllByTestId("history-end-reason");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent("Time ran out");
  });

  it("names a role once when it was practised several times in a row", async () => {
    const again = { role_profile_title: "Go Engineer" };
    mocks.get.mockResolvedValue(
      envelope([practice(1, again), practice(2, again), practice(3)]),
    );
    renderHistory();
    const titles = await screen.findAllByText("Go Engineer");
    expect(titles).toHaveLength(2);
    expect(titles[0]).not.toHaveClass("sr-only");
    expect(titles[1]).toHaveClass("sr-only");
    expect(screen.getByText("Practice role 3")).not.toHaveClass("sr-only");
  });

  it("asks the API for the period in the URL", async () => {
    mocks.search = new URLSearchParams("from=2026-10-01&to=2026-10-31");
    mocks.get.mockResolvedValue(envelope([]));
    renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "No interviews in this period.",
      }),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("/interviews", {
      params: {
        started_from: new Date(2026, 9, 1).toISOString(),
        started_to: new Date(2026, 10, 1).toISOString(),
        page: 1,
        page_size: 20,
      },
      signal: expect.any(AbortSignal),
    });
  });

  it("pages through the history, keeping the type filter, and can jump to a page", async () => {
    mocks.search = new URLSearchParams("type=practice&page=2");
    mocks.get.mockResolvedValue(
      envelope(
        Array.from({ length: 20 }, (_, i) => practice(i + 21)),
        45,
        2,
      ),
    );
    renderHistory();
    expect(
      await screen.findByText("21–40 of 45 · Page 2 of 3"),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("/interviews", {
      params: { type: "practice", page: 2, page_size: 20 },
      signal: expect.any(AbortSignal),
    });
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      null,
      "",
      "/history?type=practice",
    );
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      null,
      "",
      "/history?type=practice&page=3",
    );
    fireEvent.change(screen.getByLabelText("Jump to page"), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      null,
      "",
      "/history?type=practice&page=3",
    );
  });

  it("disables Next and Previous when there is a single page", async () => {
    mocks.get.mockResolvedValue(envelope([practice(1)], 1));
    renderHistory();
    await screen.findByText("1–1 of 1 · Page 1 of 1");
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Previous page" }),
    ).toBeDisabled();
  });

  it("shows the empty state for a new Candidate", async () => {
    mocks.get.mockResolvedValue(envelope([], 0));
    renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "You have no interviews yet.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to the dashboard" }),
    ).toHaveAttribute("href", "/dashboard");
  });

  it("offers a retry when the history cannot load", async () => {
    mocks.get
      .mockRejectedValueOnce(failure(500))
      .mockResolvedValueOnce(envelope([practice(1)]));
    renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "We couldn't load your interview history",
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("link", { name: /Practice role 1/ }),
    ).toBeInTheDocument();
  });

  it("explains a refused request without listing anything", async () => {
    mocks.get.mockRejectedValue(failure(403, "FORBIDDEN"));
    renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "You don't have access to interview history",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Practice role/ })).toBeNull();
  });

  it("has no Start practice button in the header and renders failed status with destructive badge", async () => {
    mocks.get.mockResolvedValue(
      envelope([
        practice(1, {
          status: "failed",
          evaluation_status: "failed",
          score: null,
        }),
      ]),
    );
    renderHistory();
    expect(screen.queryByRole("link", { name: "Start practice" })).toBeNull();
    const badge = await screen.findByText("Evaluation failed");
    expect(badge).toHaveAttribute("data-variant", "destructive");
    expect(badge.querySelector("svg")).not.toBeNull();
  });

  it("shows a recruitment interview whose evaluation failed as completed", async () => {
    mocks.get.mockResolvedValue(
      envelope([
        practice(1, {
          type: "recruitment",
          job_posting_title: "Platform Engineer",
          application_id: APPLICATION,
          status: "failed",
          evaluation_status: "failed",
          score: null,
        }),
      ]),
    );
    renderHistory();
    expect(await screen.findByText("Completed")).toBeInTheDocument();
    expect(screen.queryByText("Evaluation failed")).not.toBeInTheDocument();
  });

  it("offers a reset filters action when a filtered history is empty", async () => {
    mocks.search = new URLSearchParams("type=recruitment");
    mocks.get.mockResolvedValue(envelope([], 0));
    renderHistory();
    const reset = await screen.findByRole("button", { name: "Reset filters" });
    fireEvent.click(reset);
    expect(mocks.push).toHaveBeenLastCalledWith(null, "", "/history");
  });

  it("links both practice and recruitment in-progress interviews straight to their rooms", async () => {
    const ongoingPractice = practice(1, {
      status: "in_progress",
      completed_at: null,
      score: null,
    });
    const ongoingRecruitment = practice(2, {
      type: "recruitment",
      job_posting_title: "Platform Engineer",
      application_id: APPLICATION,
      status: "in_progress",
      completed_at: null,
      score: null,
    });
    mocks.get.mockResolvedValue(
      envelope([ongoingPractice, ongoingRecruitment]),
    );
    renderHistory();
    const links = await screen.findAllByRole("link", { name: "Continue" });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute(
      "href",
      `/interviews/${ongoingPractice.id}/room`,
    );
    expect(links[1]).toHaveAttribute(
      "href",
      `/interviews/${ongoingRecruitment.id}/room`,
    );
  });
});
