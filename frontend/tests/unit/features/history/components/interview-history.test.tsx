import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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

const company = (i: number, over: Record<string, unknown> = {}) =>
  practice(i, {
    type: "recruitment",
    role_profile_title: null,
    job_posting_title: `Company job ${i}`,
    application_id: APPLICATION,
    ...over,
  });

const ROLE = "77777777-7777-4777-8777-000000000001";
const role = (i = 1, over: Record<string, unknown> = {}) => ({
  role_profile_id: `77777777-7777-4777-8777-${String(i).padStart(12, "0")}`,
  title: `Practice role ${i}`,
  seniority_level: "mid",
  session_count: 1,
  last_started_at: "2026-10-20T08:00:00Z",
  best_score: 72,
  latest_score: 72,
  ...over,
});

const ok = (data: unknown) => ({ data: { success: true, data } });

type Params = Record<string, unknown>;
// Answers the three reads of the screen: the practised roles, the sessions of a role and the company interviews.
function serve({
  roles = [],
  rolesTotal = roles.length,
  sessions = [],
  sessionTotal = sessions.length,
  companies = [],
  companyTotal = companies.length,
}: {
  roles?: unknown[];
  rolesTotal?: number;
  sessions?: unknown[];
  sessionTotal?: number;
  companies?: unknown[];
  companyTotal?: number;
}) {
  mocks.get.mockImplementation(
    async (path: string, { params }: { params: Params }) => {
      const page = Number(params.page);
      if (path === "/interviews/practice-roles")
        return ok({
          items: roles,
          total: rolesTotal,
          session_total: sessionTotal,
          page,
          page_size: 10,
        });
      if (params.type === "recruitment")
        return ok({
          items: companies,
          total: companyTotal,
          page,
          page_size: 20,
        });
      return ok({
        items: sessions.slice((page - 1) * 20, page * 20),
        total: sessionTotal,
        page,
        page_size: 20,
      });
    },
  );
}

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
  it("keeps practice and company interviews on two tabs that say how many each holds", async () => {
    serve({
      roles: [role()],
      sessions: [practice(1)],
      companies: [company(2), company(3)],
    });
    renderHistory();
    expect(
      await screen.findByRole("tab", { name: "Practice 1" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("tab", { name: "Company interviews 2" }),
    ).toHaveAttribute("aria-selected", "false");
    expect(screen.getByText("1 role")).toBeInTheDocument();
    expect(screen.queryByText("Company job 2")).toBeNull();
  });

  it("changes the tab through the URL, keeps the period and goes back to the first page", async () => {
    mocks.search = new URLSearchParams("from=2026-10-01&page=3");
    serve({ roles: [role()], rolesTotal: 25 });
    renderHistory();
    const tab = await screen.findByRole("tab", { name: /Company interviews/ });
    fireEvent.mouseDown(tab, { button: 0 });
    expect(mocks.push).toHaveBeenLastCalledWith(
      null,
      "",
      "/history?type=recruitment&from=2026-10-01",
    );
  });

  it("sums up each role and opens the one practised last", async () => {
    serve({
      roles: [
        role(1, { session_count: 3, best_score: 87.7, latest_score: null }),
        role(2, { session_count: 1, best_score: 5.25, latest_score: 5.25 }),
      ],
      sessions: [practice(1), practice(2), practice(3)],
    });
    renderHistory();
    const first = await screen.findByRole("button", {
      name: /^Practice role 1/,
    });
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(first).toHaveTextContent("Mid-level · 3 sessions · Last practiced");
    expect(first).toHaveTextContent("Best 87.70");
    // The newest session has no score, which is not the same as zero.
    expect(first).toHaveTextContent("Latest —No score");

    const second = screen.getByRole("button", { name: /^Practice role 2/ });
    expect(second).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveTextContent("Latest 5.25");
    expect(second).not.toHaveTextContent("Best");

    await screen.findByRole("list", {
      name: "Practice sessions of Practice role 1",
    });
    expect(mocks.get).toHaveBeenCalledWith("/interviews", {
      params: {
        type: "practice",
        role_profile_id: ROLE,
        page: 1,
        page_size: 20,
      },
      signal: expect.any(AbortSignal),
    });
    fireEvent.click(second);
    expect(second).toHaveAttribute("aria-expanded", "true");
  });

  it("shows exactly one result for every session", async () => {
    const left = { end_reason: "left" };
    serve({
      roles: [role(1, { session_count: 3 })],
      sessions: [
        practice(1, { ...left, score: 62.5 }),
        practice(2, {
          ...left,
          status: "failed",
          evaluation_status: "failed",
          score: null,
        }),
        practice(3, { ...left, score: null, score_outcome: "withheld" }),
      ],
    });
    renderHistory();
    const list = await screen.findByRole("list", { name: /sessions of/ });
    const rows = within(list).getAllByRole("listitem");
    expect(
      rows.map((row) =>
        within(row)
          .getAllByTestId("history-result")
          .map((result) => result.textContent),
      ),
    ).toEqual([["62.50 / 100"], ["No score"], ["No score"]]);
    // How it ended, and why there is no score, is told by the report.
    expect(screen.queryByText(/left early|evaluation failed/i)).toBeNull();
  });

  it("opens the report of a session and continues one that is still running", async () => {
    serve({
      roles: [role(1, { session_count: 2 })],
      sessions: [
        practice(1, { status: "in_progress", completed_at: null, score: null }),
        practice(2),
      ],
    });
    renderHistory();
    expect(
      await screen.findByRole("link", { name: /^Continue Practice role 1/ }),
    ).toHaveAttribute("href", `/interviews/${practice(1).id}/room`);
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^Open report of Practice role 1/ }),
    ).toHaveAttribute("href", `/reports/${practice(2).id}`);
  });

  it("previews three sessions, shows all on request and loads further pages", async () => {
    serve({
      roles: [role(1, { session_count: 23 })],
      sessions: Array.from({ length: 23 }, (_, i) => practice(i + 1)),
    });
    renderHistory();
    const list = await screen.findByRole("list", { name: /sessions of/ });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(
      screen.getByRole("button", { name: "Show all 23 sessions" }),
    );
    expect(within(list).getAllByRole("listitem")).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() =>
      expect(within(list).getAllByRole("listitem")).toHaveLength(23),
    );
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("asks for the period of the URL in every list", async () => {
    mocks.search = new URLSearchParams("from=2026-10-01&to=2026-10-31");
    serve({ roles: [role()], sessions: [practice(1)] });
    renderHistory();
    await screen.findByRole("list", { name: /sessions of/ });
    expect(mocks.get).toHaveBeenCalledTimes(3);
    for (const [, { params }] of mocks.get.mock.calls)
      expect(params).toMatchObject({
        started_from: new Date(2026, 9, 1).toISOString(),
        started_to: new Date(2026, 10, 1).toISOString(),
      });
  });

  it("asks to select dates until a period is chosen", async () => {
    serve({ roles: [role()], sessions: [practice(1)] });
    const view = renderHistory();
    expect(
      await screen.findByRole("button", { name: "Period: Select dates" }),
    ).toBeInTheDocument();
    view.unmount();

    mocks.search = new URLSearchParams("from=2026-10-01&to=2026-10-31");
    renderHistory();
    expect(
      await screen.findByRole("button", {
        name: "Period: Oct 1, 2026 – Oct 31, 2026",
      }),
    ).toBeInTheDocument();
  });

  it("offers a reset when the period holds nothing", async () => {
    mocks.search = new URLSearchParams("type=recruitment&from=2026-10-01");
    serve({});
    renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "No interviews in this period.",
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      null,
      "",
      "/history?type=recruitment",
    );
  });

  it("pages through the roles, and has no pages when one is enough", async () => {
    mocks.search = new URLSearchParams("page=2");
    serve({ roles: [role()], rolesTotal: 25, sessions: [practice(1)] });
    const view = renderHistory();
    expect(
      await screen.findByText("11–20 of 25 · Page 2 of 3"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(mocks.push).toHaveBeenLastCalledWith(null, "", "/history?page=3");
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(mocks.push).toHaveBeenLastCalledWith(null, "", "/history");
    view.unmount();

    mocks.search = new URLSearchParams();
    serve({ roles: [role()], sessions: [practice(1)] });
    renderHistory();
    await screen.findByText("1 role");
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  });

  it("says only that a company interview is finished, links its Application and never shows a score", async () => {
    mocks.search = new URLSearchParams("type=recruitment");
    serve({
      companies: [
        company(1, { end_reason: "timed_out" }),
        // Neither the evaluation nor its failure is the Candidate's to see.
        company(2, { status: "failed", evaluation_status: "failed" }),
        company(4, { status: "pending", evaluation_status: "pending" }),
        company(3, { status: "in_progress", completed_at: null }),
      ],
    });
    renderHistory();
    const rows = within(
      await screen.findByRole("list", { name: "Your company interviews" }),
    ).getAllByRole("listitem");
    expect(
      rows.map((row) =>
        within(row)
          .getAllByTestId("history-result")
          .map((result) => result.textContent),
      ),
    ).toEqual([["Finished"], ["Finished"], ["Finished"], ["In progress"]]);
    // The rows carry score 72: a recruitment score must not reach the screen.
    expect(screen.queryByText(/\/ 100/)).toBeNull();
    expect(
      within(rows[0]!).getByRole("link", {
        name: "Open the report of Company job 1",
      }),
    ).toHaveAttribute("href", `/reports/${company(1).id}`);
    expect(
      within(rows[0]!).getByRole("link", { name: "View application" }),
    ).toHaveAttribute("href", `/applications/${APPLICATION}`);
    expect(
      within(rows[3]!).getByRole("link", { name: "Continue" }),
    ).toHaveAttribute("href", `/interviews/${company(3).id}/room`);
  });

  it("invites a new Candidate to practice, or to find a job", async () => {
    serve({});
    const view = renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "You have no practice interviews yet.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Start practice" }),
    ).toHaveAttribute("href", "/interviews");
    view.unmount();

    mocks.search = new URLSearchParams("type=recruitment");
    renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "You have no recruitment interviews yet.",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Find jobs" })).toHaveAttribute(
      "href",
      "/jobs",
    );
  });

  it("offers a retry when the history cannot load", async () => {
    mocks.get.mockRejectedValue(failure(500));
    renderHistory();
    expect(
      await screen.findByRole("heading", {
        name: "We couldn't load your interview history",
      }),
    ).toBeInTheDocument();
    serve({ roles: [role()], sessions: [practice(1)] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: /^Practice role 1/ }),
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
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("shows Vietnamese labels and preserves stored interview content", async () => {
    serve({ roles: [role()], sessions: [practice(1)] });
    renderHistory("vi");
    expect(
      await screen.findByRole("tab", { name: "Luyện tập 1" }),
    ).toBeInTheDocument();
    const list = await screen.findByRole("list", {
      name: "Các buổi luyện tập của Practice role 1",
    });
    expect(list).toHaveTextContent("72,00 / 100");
    expect(list).toHaveTextContent("Mở báo cáo");
  });
});
