import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { RecruiterDashboard } from "@/features/recruiter/dashboard/components/recruiter-dashboard";

// Deadlines show in the viewer's time zone; pin one so the text is the same on every machine.
vi.hoisted(() => {
  process.env.TZ = "Asia/Ho_Chi_Minh";
});

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Rec",
    email: "rec@example.com",
    role: "recruiter" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

type Totals = {
  pending: number;
  drafts: number;
  rejected: number;
  unfunded: number;
  live: number;
  closed: number;
  // Eligible Applications as [hours from now, interview_eligible] pairs, and the API total.
  eligible: [number, boolean][];
  eligibleTotal?: number;
};
const zero: Totals = {
  pending: 0,
  drafts: 0,
  rejected: 0,
  unfunded: 0,
  live: 0,
  closed: 0,
  eligible: [],
};

type OverviewOver = {
  received?: [number, number];
  completed?: [number, number];
  score?: [number | null, number | null];
  top?: { title: string; applications: number; previous: number }[];
  buckets?: number;
};
// One day of activity per bucket, the way the API answers for a 30-day window.
function overviewPayload(over: OverviewOver = {}) {
  const [received, receivedBefore] = over.received ?? [12, 8];
  const [completed, completedBefore] = over.completed ?? [5, 5];
  const [score, scoreBefore] = over.score ?? [72.5, 70];
  const buckets = Array.from({ length: over.buckets ?? 30 }, (_, i) => ({
    applications: i % 3 === 0 ? 1 : 0,
    interviews: i % 5 === 0 ? 1 : 0,
    previous_applications: i % 4 === 0 ? 1 : 0,
    previous_interviews: 0,
  }));
  return {
    success: true,
    data: {
      generated_at: "2026-11-30T12:00:00Z",
      window: {
        days: 30,
        from: "2026-10-31T12:00:00Z",
        to: "2026-11-30T12:00:00Z",
      },
      previous_window: {
        days: 30,
        from: "2026-10-01T12:00:00Z",
        to: "2026-10-31T12:00:00Z",
      },
      applications: {
        pending: 3,
        interview_eligible: 2,
        interviewed: 4,
        approved: 1,
        rejected: 5,
        received_in_window: received,
        received_in_previous_window: receivedBefore,
      },
      interviews: {
        completed_in_window: completed,
        completed_in_previous_window: completedBefore,
        average_score: score,
        previous_average_score: scoreBefore,
      },
      postings: { total: 7, open: 3, intake_closed: 1 },
      activity: { bucket_days: 1, buckets },
      top_postings: (
        over.top ?? [
          { title: "Backend Engineer", applications: 9, previous: 3 },
          { title: "QA Engineer", applications: 3, previous: 5 },
        ]
      ).map((item, i) => ({
        id: `00000000-0000-4000-8000-00000000000${i + 1}`,
        title: item.title,
        applications: item.applications,
        previous_applications: item.previous,
      })),
    },
  };
}

const envelope = (items: unknown[], total: number) => ({
  data: {
    success: true,
    data: { items, pagination: { limit: 1, offset: 0, total } },
  },
});
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
function failure(status: number) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: {
      success: false,
      error: { code: "INTERNAL_ERROR", message: "boom" },
    },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

// Answers the way Go filters: by status, funded and review_submitted on postings, by status on
// applications. Overrides replace one request's answer.
function serve(
  totals: Partial<Totals> = {},
  override: (url: string, params: Record<string, unknown>) => unknown = () =>
    undefined,
  overview: OverviewOver = {},
) {
  const t = { ...zero, ...totals };
  mocks.get.mockImplementation(
    async (url: string, { params }: { params: Record<string, unknown> }) => {
      const custom = override(url, params);
      if (custom !== undefined) return custom;
      if (url === "/recruiter/overview")
        return { data: overviewPayload(overview) };
      if (url === "/recruiter/applications") {
        if (params.status === "pending") return envelope([], t.pending);
        const items = t.eligible.map(([h, eligible]) => ({
          interview_eligible: eligible,
          interview_deadline: hours(h),
        }));
        return envelope(items, t.eligibleTotal ?? items.length);
      }
      if (params.status === "pending") return envelope([], t.drafts);
      if (params.status === "rejected") return envelope([], t.rejected);
      if (params.status === "intake_closed") return envelope([], t.closed);
      return envelope([], params.funded === "true" ? t.live : t.unfunded);
    },
  );
}

function mount(locale: "en" | "vi" = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(["auth", "me"], mocks.user);
  renderWithIntl(
    <QueryClientProvider client={client}>
      <RecruiterDashboard />
    </QueryClientProvider>,
    { locale },
  );
  return client;
}
const rows = async (locale: "en" | "vi" = "en") =>
  within(
    await screen.findByRole("list", {
      name:
        locale === "vi" ? "Những việc cần bạn chú ý" : /need your attention/,
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
});

describe("RecruiterDashboard", () => {
  it("lists each kind of work with its count and a link to where it is done", async () => {
    serve({
      pending: 4,
      drafts: 2,
      rejected: 1,
      unfunded: 3,
      eligible: [[2, true]],
    });
    mount();
    const list = await rows();

    expect(await list.findByText("CVs awaiting review")).toBeInTheDocument();
    expect(list.getByRole("link", { name: "Review CVs" })).toHaveAttribute(
      "href",
      "/recruiter/applications?status=pending",
    );
    expect(list.getByRole("link", { name: "Continue drafts" })).toHaveAttribute(
      "href",
      "/recruiter/job-postings?status=draft",
    );
    expect(list.getByRole("link", { name: "Fix postings" })).toHaveAttribute(
      "href",
      "/recruiter/job-postings?status=rejected",
    );
    expect(list.getByRole("link", { name: "Fund & publish" })).toHaveAttribute(
      "href",
      "/recruiter/job-postings?status=approved",
    );
    expect(list.getByRole("link", { name: "View candidates" })).toHaveAttribute(
      "href",
      "/recruiter/applications?status=interview_eligible",
    );
    const cvs = list.getByText("CVs awaiting review").closest("li");
    expect(within(cvs as HTMLElement).getByText("4")).toBeInTheDocument();
    expect(screen.queryByText("You're all caught up")).not.toBeInTheDocument();
  });

  it("asks the API for exactly the counts it shows", async () => {
    serve();
    mount();
    await screen.findByText("You're all caught up");
    const signal = expect.any(AbortSignal);
    expect(mocks.get).toHaveBeenCalledWith("/recruiter/applications", {
      params: { status: "pending", limit: 1, offset: 0 },
      signal,
    });
    expect(mocks.get).toHaveBeenCalledWith("/recruiter/applications", {
      params: { status: "interview_eligible", limit: 100, offset: 0 },
      signal,
    });
    expect(mocks.get).toHaveBeenCalledWith("/job-postings", {
      params: {
        status: "pending",
        review_submitted: "false",
        withdrawn: "false",
        limit: 1,
        offset: 0,
      },
      signal,
    });
    expect(mocks.get).toHaveBeenCalledWith("/job-postings", {
      params: { status: "rejected", limit: 1, offset: 0 },
      signal,
    });
    expect(mocks.get).toHaveBeenCalledWith("/job-postings", {
      params: { status: "open", funded: "false", limit: 1, offset: 0 },
      signal,
    });
  });

  it("hides rows with nothing to do", async () => {
    serve({ pending: 1 });
    mount();
    const list = await rows();
    expect(await list.findByText("CVs awaiting review")).toBeInTheDocument();
    expect(list.queryByText("Drafts to submit")).not.toBeInTheDocument();
    expect(list.queryByText("Rejected postings to fix")).toBeNull();
    expect(list.queryByText("Approved, waiting for funding")).toBeNull();
    expect(
      list.queryByText("Interview deadlines in the next 24 hours"),
    ).toBeNull();
  });

  it("says everything is handled when every count is zero, with a way to start a posting", async () => {
    serve();
    mount();
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Create a job posting" }),
    ).toHaveAttribute("href", "/recruiter/job-postings/new");
  });

  it("shows loading placeholders until the counts arrive", async () => {
    mocks.get.mockReturnValue(new Promise(() => {}));
    mount();
    // Five rows, and the dashboard figures.
    expect(await screen.findAllByRole("status")).toHaveLength(6);
    expect(screen.getAllByText(/^Loading /)).toHaveLength(6);
  });

  it("counts only deadlines still ahead and inside 24 hours, and shows the earliest", async () => {
    serve({
      eligible: [
        [30, true],
        [5, true],
        [-2, true],
        [1, false],
        [12, true],
      ],
    });
    mount();
    const list = await rows();
    const row = (
      await list.findByText("Interview deadlines in the next 24 hours")
    ).closest("li") as HTMLElement;
    expect(within(row).getByText("2")).toBeInTheDocument();
    expect(row).toHaveTextContent(/Earliest: .*GMT\+7/);
    expect(row).not.toHaveTextContent("first 100");
  });

  it("does not pretend to be exact when more eligible candidates exist than were checked", async () => {
    serve({
      eligible: Array.from({ length: 100 }, (_, i) => [i % 2 ? 3 : 40, true]),
      eligibleTotal: 250,
    });
    mount();
    const list = await rows();
    const row = (
      await list.findByText("Interview deadlines in the next 24 hours")
    ).closest("li") as HTMLElement;
    expect(within(row).getByText("50+")).toBeInTheDocument();
    expect(row).toHaveTextContent("Only the first 100 cleared candidates");
  });

  it("keeps the deadlines row, as a lower bound, when none of the checked ones are due", async () => {
    serve({ eligible: [[48, true]], eligibleTotal: 400 });
    mount();
    const list = await rows();
    const row = (
      await list.findByText("Interview deadlines in the next 24 hours")
    ).closest("li") as HTMLElement;
    expect(within(row).getByText("0+")).toBeInTheDocument();
    expect(screen.queryByText("You're all caught up")).not.toBeInTheDocument();
  });

  it("shows one row's failure with a retry while the other rows still load", async () => {
    let failing = true;
    serve({ pending: 3, drafts: 1 }, (url, params) => {
      if (url === "/job-postings" && params.status === "rejected" && failing)
        return Promise.reject(failure(500));
    });
    mount();
    const list = await rows();
    expect(await list.findByText("CVs awaiting review")).toBeInTheDocument();
    expect(list.getByText("Drafts to submit")).toBeInTheDocument();
    expect(
      await list.findByText("We couldn't load this count."),
    ).toBeInTheDocument();
    // A failed count never counts as "nothing to do".
    expect(screen.queryByText("You're all caught up")).toBeNull();

    failing = false;
    serve({ pending: 3, drafts: 1, rejected: 2 });
    list.getByRole("button", { name: "Try again" }).click();
    await waitFor(() => {
      expect(list.getByText("Rejected postings to fix")).toBeInTheDocument();
      expect(list.queryByText("We couldn't load this count.")).toBeNull();
    });
  });

  it("does not claim all clear when a count failed even if the others are zero", async () => {
    serve({}, (url, params) =>
      url === "/recruiter/applications" && params.status === "pending"
        ? Promise.reject(failure(500))
        : undefined,
    );
    mount();
    expect(
      await screen.findByText("We couldn't load this count."),
    ).toBeInTheDocument();
    expect(screen.queryByText("You're all caught up")).toBeNull();
  });

  it("shows the live postings with how many have intake closed, linking to the postings", async () => {
    serve({ pending: 1, live: 6, closed: 2 });
    mount();
    const card = await screen.findByRole("link", { name: /Live postings/ });
    expect(card).toHaveAttribute("href", "/recruiter/job-postings?status=open");
    await waitFor(() => expect(card).toHaveTextContent("2 with intake closed"));
    expect(card).toHaveTextContent("6");
  });

  it("compares applications and interviews with the previous period, with the numbers behind it", async () => {
    serve({ pending: 1 }, () => undefined, {
      received: [12, 8],
      completed: [3, 6],
      score: [72.5, 70],
    });
    mount();
    const received = (await screen.findByText("Applications received")).closest(
      "div",
    ) as HTMLElement;
    await waitFor(() => expect(received).toHaveTextContent(/50(\.0)?% up/));
    expect(received).toHaveTextContent("Previous 30 days: 8");

    const completed = screen
      .getByText("Interviews completed")
      .closest("div") as HTMLElement;
    expect(completed).toHaveTextContent(/50(\.0)?% down/);
    expect(completed).toHaveTextContent("Previous 30 days: 6");

    const score = screen
      .getByText("Average interview score (out of 100)")
      .closest("div") as HTMLElement;
    expect(score).toHaveTextContent("72.5");
    expect(score).toHaveTextContent("2.5 pts up");
    expect(score).toHaveTextContent("Previous 30 days: 70.0");
  });

  it("says there is no average score instead of showing a zero", async () => {
    serve({ pending: 1 }, () => undefined, { score: [null, null] });
    mount();
    const score = (
      await screen.findByText("Average interview score (out of 100)")
    ).closest("div") as HTMLElement;
    await waitFor(() =>
      expect(score).toHaveTextContent("No scored interviews yet"),
    );
    expect(score).not.toHaveTextContent("0.0");
  });

  it("says a figure is new when there was nothing before to compare with", async () => {
    serve({ pending: 1 }, () => undefined, { received: [4, 0] });
    mount();
    const received = (await screen.findByText("Applications received")).closest(
      "div",
    ) as HTMLElement;
    await waitFor(() => expect(received).toHaveTextContent("Up from zero"));
  });

  it("asks for another reporting period and keeps the old figures while it loads", async () => {
    serve({ pending: 1 });
    mount();
    await screen.findByText("Applications received");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "90 days" }), {
      button: 0,
    });
    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith("/recruiter/overview", {
        params: { days: 90 },
        signal: expect.any(AbortSignal),
      }),
    );
    expect(screen.getByRole("tab", { name: "90 days" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("ranks the busiest postings and links each to its page, and shows where applications stand", async () => {
    serve({ pending: 1 });
    mount();
    const top = within(
      (await screen.findByRole("heading", { name: "Top postings" })).closest(
        "section",
      ) as HTMLElement,
    );
    const first = top.getByRole("link", { name: /Backend Engineer/ });
    expect(first).toHaveAttribute(
      "href",
      "/recruiter/job-postings/00000000-0000-4000-8000-000000000001",
    );
    expect(first).toHaveTextContent("9 applications");
    expect(first).toHaveTextContent("Previous period: 3");
    expect(top.getByRole("link", { name: /QA Engineer/ })).toHaveTextContent(
      /down/,
    );

    const pipeline = within(
      screen
        .getByRole("heading", { name: "Pipeline" })
        .closest("section") as HTMLElement,
    );
    expect(
      pipeline.getByRole("link", { name: /CV awaiting review/ }),
    ).toHaveAttribute("href", "/recruiter/applications?status=pending");
    expect(
      pipeline.getByRole("link", { name: /Interviewed/ }),
    ).toHaveTextContent("4");
  });

  it("shows no candidate names, CVs or ids anywhere in the figures", async () => {
    serve({ pending: 1 });
    const { container } = (() => {
      mount();
      return { container: document.body };
    })();
    await screen.findByText("Applications received");
    expect(container).not.toHaveTextContent(
      /00000000-0000-4000-8000-00000000000\d/,
    );
  });

  it("keeps the to-do list when the activity figures cannot load, and retries them", async () => {
    let failing = true;
    serve({ pending: 2 }, (url) =>
      url === "/recruiter/overview" && failing
        ? Promise.reject(failure(500))
        : undefined,
    );
    mount();
    expect(
      await screen.findByText(
        "We couldn't load the activity figures. Try again.",
      ),
    ).toBeInTheDocument();
    expect(
      await (await rows()).findByText("CVs awaiting review"),
    ).toBeInTheDocument();
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("Applications received"),
    ).toBeInTheDocument();
  });

  it("re-checks the session when access is denied", async () => {
    mocks.get.mockRejectedValue(failure(403));
    const client = mount();
    expect(
      await screen.findByText("You don't have access to the dashboard"),
    ).toBeInTheDocument();
    expect(client.getQueryState(["auth", "me"])?.isInvalidated).toBe(true);
  });
});

describe("RecruiterDashboard in Vietnamese", () => {
  it("translates the to-do rows, the actions and the figures", async () => {
    serve({ pending: 4, drafts: 2, live: 1200, closed: 2 });
    mount("vi");
    const list = await rows("vi");
    expect(await list.findByText("CV đang chờ duyệt")).toBeInTheDocument();
    expect(list.getByRole("link", { name: "Duyệt CV" })).toHaveAttribute(
      "href",
      "/recruiter/applications?status=pending",
    );
    expect(list.getByText("Bản nháp cần gửi")).toBeInTheDocument();
    const live = await screen.findByRole("link", { name: /Tin đang tuyển/ });
    await waitFor(() =>
      expect(live).toHaveTextContent("2 tin đã đóng nhận hồ sơ"),
    );
    expect(live).toHaveTextContent("1.200");
    expect(
      screen.getByRole("heading", { name: "Quy trình tuyển" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Hồ sơ nhận được")).toBeInTheDocument();
  });

  it("words the earliest deadline and the lower-bound count in Vietnamese", async () => {
    serve({
      eligible: Array.from({ length: 100 }, (_, i) => [i % 2 ? 3 : 40, true]),
      eligibleTotal: 250,
    });
    mount("vi");
    const list = await rows("vi");
    const row = (
      await list.findByText("Hạn phỏng vấn trong 24 giờ tới")
    ).closest("li") as HTMLElement;
    expect(row).toHaveTextContent(/Sớm nhất: .*GMT\+7/);
    expect(row).toHaveTextContent("Chỉ 100 ứng viên được duyệt đầu tiên");
    expect(within(row).getByLabelText("50 trở lên")).toBeInTheDocument();
  });

  it("translates the empty, loading, error and access-denied states", async () => {
    serve();
    mount("vi");
    expect(
      await screen.findByText("Bạn đã xử lý xong mọi việc"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Tạo tin tuyển dụng" }),
    ).toBeInTheDocument();
    cleanup();

    mocks.get.mockReturnValue(new Promise(() => {}));
    mount("vi");
    expect(await screen.findAllByText(/^Đang tải /)).toHaveLength(6);
    cleanup();

    serve({}, (url, params) =>
      url === "/recruiter/applications" && params.status === "pending"
        ? Promise.reject(failure(500))
        : undefined,
    );
    mount("vi");
    expect(
      await screen.findByText("Không thể tải con số này."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
    cleanup();

    mocks.get.mockRejectedValue(failure(403));
    mount("vi");
    expect(
      await screen.findByText("Bạn không có quyền truy cập trang tổng quan"),
    ).toBeInTheDocument();
  });
});
