import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { CandidateApplicationList } from "@/features/candidate/applications/components/application-list";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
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

const item = (i: number, over: Record<string, unknown> = {}) => ({
  id: `44444444-4444-4444-8444-${String(i).padStart(12, "0")}`,
  job_posting_id: "33333333-3333-4333-8333-333333333333",
  job_posting_title: `Backend Engineer ${i}`,
  status: "pending",
  reject_reason: null,
  interview_deadline: null,
  can_start_interview: false,
  created_at: "2026-10-20T08:00:00Z",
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

function renderList() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <CandidateApplicationList />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
  mocks.search = new URLSearchParams();
});

describe("CandidateApplicationList", () => {
  it("shows a loading state, then each application with its status", async () => {
    mocks.get.mockResolvedValue(
      envelope([
        item(1),
        item(2, { status: "rejected", reject_reason: "Missing Go" }),
        item(3, { status: "approved" }),
      ]),
    );
    renderList();
    expect(screen.getByRole("status")).toHaveTextContent(
      /loading your applications/i,
    );

    const list = await screen.findByRole("list", { name: "Your applications" });
    const rows = within(list)
      .getAllByRole("listitem")
      .filter((row) => row.parentElement === list);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Awaiting CV review");
    expect(rows[1]).toHaveTextContent("Not selected");
    expect(rows[2]).toHaveTextContent("Approved");
    expect(
      screen.getByRole("link", { name: "Backend Engineer 1" }),
    ).toHaveAttribute("href", `/applications/${item(1).id}`);
    expect(mocks.get).toHaveBeenCalledWith("/applications", {
      params: { page: 1, page_size: 20 },
      signal: expect.any(AbortSignal),
    });
  });

  it("shows the progress and next action of each application, without the company line", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-29T08:00:00Z"));
    try {
      mocks.get.mockResolvedValue(
        envelope([
          item(1, {
            company_name: "Acme",
            job_posting_location: "Ha Noi",
            status: "interview_eligible",
            can_start_interview: true,
            interview_deadline: "2026-10-29T10:30:00Z",
          }),
          item(2, {
            status: "rejected",
            reject_reason: "Missing Go",
            company_name: null,
          }),
        ]),
      );
      renderList();
      const list = await screen.findByRole("list", {
        name: "Your applications",
      });
      const [eligible, rejected] = within(list)
        .getAllByRole("listitem")
        .filter((row) => row.parentElement === list);
      expect(eligible).not.toHaveTextContent("Acme · Ha Noi");
      const progress = within(eligible).getByRole("list", {
        name: "Application progress",
      });
      expect(
        within(progress)
          .getAllByRole("listitem")
          .find((step) => step.getAttribute("aria-current") === "step"),
      ).toHaveTextContent("Interview");
      expect(
        within(eligible).getByRole("link", { name: /Start interview/ }),
      ).toHaveAttribute(
        "href",
        `/interviews/new/preflight?applicationId=${item(1).id}`,
      );
      expect(eligible).toHaveTextContent("2 h 30 min left");
      expect(rejected).toHaveTextContent("Recruiter's note: Missing Go");
      expect(
        within(rejected).getByRole("link", {
          name: "View application for Backend Engineer 2",
        }),
      ).toHaveAttribute("href", `/applications/${item(2).id}`);
      expect(
        within(
          within(rejected).getByRole("list", { name: "Application progress" }),
        ).getByText(/CV review/),
      ).toHaveTextContent("ended here");
    } finally {
      vi.useRealTimers();
    }
  });

  it("pages through the list from the URL", async () => {
    mocks.search = new URLSearchParams("page=2");
    mocks.get.mockResolvedValue(
      envelope(
        Array.from({ length: 20 }, (_, i) => item(i + 21)),
        45,
        2,
      ),
    );
    renderList();
    expect(await screen.findByText("Showing 21–40 of 45")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("/applications", {
      params: { page: 2, page_size: 20 },
      signal: expect.any(AbortSignal),
    });
    expect(screen.getByRole("link", { name: "Previous" })).toHaveAttribute(
      "href",
      "/applications?page=1",
    );
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute(
      "href",
      "/applications?page=3",
    );
  });

  it("disables Next on the last page", async () => {
    mocks.get.mockResolvedValue(envelope([item(1)], 1));
    renderList();
    await screen.findByRole("list", { name: "Your applications" });
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
  });

  it("shows the empty state when the Candidate has not applied", async () => {
    mocks.get.mockResolvedValue(envelope([], 0));
    renderList();
    expect(
      await screen.findByRole("heading", {
        name: "You haven't applied to any postings yet.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Browse the Job Board" }),
    ).toHaveAttribute("href", "/jobs");
  });

  it("offers a retry when the list cannot load", async () => {
    mocks.get
      .mockRejectedValueOnce(failure(500))
      .mockResolvedValueOnce(envelope([item(1)]));
    renderList();
    expect(
      await screen.findByRole("heading", {
        name: "We couldn't load your applications",
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("list", { name: "Your applications" }),
    ).toBeInTheDocument();
  });

  it("explains a refused request without listing anything", async () => {
    mocks.get.mockRejectedValue(failure(403, "FORBIDDEN"));
    renderList();
    expect(
      await screen.findByRole("heading", {
        name: "You don't have access to applications",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("gives start and resume links item-specific accessible names containing visible text and shows status icons", async () => {
    mocks.get.mockResolvedValue(
      envelope([
        item(1, {
          status: "interview_eligible",
          can_start_interview: true,
        }),
        item(2, {
          status: "interview_eligible",
          can_start_interview: true,
          interview: {
            id: "55555555-5555-4555-8555-555555555555",
            completed_at: null,
            status: "in_progress",
          },
        }),
      ]),
    );
    renderList();

    expect(
      await screen.findByRole("link", {
        name: "Start interview for Backend Engineer 1",
      }),
    ).toHaveAttribute(
      "href",
      `/interviews/new/preflight?applicationId=${item(1).id}`,
    );
    expect(
      screen.getByRole("link", {
        name: "Resume interview for Backend Engineer 2",
      }),
    ).toHaveAttribute(
      "href",
      `/interviews/new/preflight?applicationId=${item(2).id}`,
    );

    const badges = screen.getAllByText("Interview eligible", {
      selector: "li span",
    });
    expect(badges[0].querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("shows skeleton rows while switching pages", async () => {
    mocks.get
      .mockResolvedValueOnce(
        envelope(
          Array.from({ length: 20 }, (_, i) => item(i + 1)),
          25,
          1,
        ),
      )
      .mockReturnValueOnce(new Promise(() => {}));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const tree = () => (
      <QueryClientProvider client={client}>
        <CandidateApplicationList />
      </QueryClientProvider>
    );
    const view = renderWithIntl(tree());
    await screen.findByText("Showing 1–20 of 25");

    mocks.search = new URLSearchParams("page=2");
    view.rerender(tree());
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Loading your applications…",
    );
    // Skeleton rows stand in for the list, so the previous page is not mistaken for the new one.
    expect(
      screen.queryByRole("list", { name: "Your applications" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("replaces Start interview with View application once the deadline passes locally", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-29T12:00:00Z"));
    try {
      mocks.get.mockResolvedValue(
        envelope([
          item(1, {
            status: "interview_eligible",
            can_start_interview: true,
            interview_deadline: "2026-10-29T11:59:00Z",
          }),
        ]),
      );
      renderList();
      expect(
        await screen.findByRole("link", {
          name: "View application for Backend Engineer 1",
        }),
      ).toHaveAttribute("href", `/applications/${item(1).id}`);
      expect(
        screen.queryByRole("link", { name: /Start interview/ }),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
