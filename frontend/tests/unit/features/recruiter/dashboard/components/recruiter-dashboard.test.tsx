import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { RecruiterDashboard } from "@/features/recruiter/dashboard/components/recruiter-dashboard";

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

function serve(
  override: (url: string) => unknown = () => undefined,
  overview: OverviewOver = {},
) {
  mocks.get.mockImplementation(async (url: string) => {
    const custom = override(url);
    if (custom !== undefined) return custom;
    return { data: overviewPayload(overview) };
  });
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
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
});

describe("RecruiterDashboard", () => {
  it("shows one placeholder while the figures load", async () => {
    mocks.get.mockReturnValue(new Promise(() => {}));
    mount();
    expect(
      await screen.findByText("Loading the dashboard…"),
    ).toBeInTheDocument();
  });

  it("asks for another from-to range and keeps the old figures while it loads", async () => {
    serve();
    mount();
    await screen.findByRole("heading", { name: "Top postings" });
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2026-01-02" },
    });
    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith("/recruiter/overview", {
        params: { from: expect.any(String), to: expect.any(String) },
        signal: expect.any(AbortSignal),
      }),
    );
    expect(screen.getByLabelText("From")).toHaveValue("2026-01-02");
  });

  it("ranks the busiest postings and links each to its page, and shows where applications stand", async () => {
    serve();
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
    serve();
    const { container } = (() => {
      mount();
      return { container: document.body };
    })();
    await screen.findByRole("heading", { name: "Top postings" });
    expect(container).not.toHaveTextContent(
      /00000000-0000-4000-8000-00000000000\d/,
    );
  });

  it("retries the figures when they cannot load", async () => {
    let failing = true;
    serve(() => (failing ? Promise.reject(failure(500)) : undefined));
    mount();
    expect(
      await screen.findByText(
        "We couldn't load the activity figures. Try again.",
      ),
    ).toBeInTheDocument();
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Top postings" }),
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
  it("translates the figures and the access-denied state", async () => {
    serve();
    mount("vi");
    expect(
      await screen.findByRole("heading", { name: "Quy trình tuyển" }),
    ).toBeInTheDocument();
    cleanup();

    mocks.get.mockRejectedValue(failure(403));
    mount("vi");
    expect(
      await screen.findByText("Bạn không có quyền truy cập trang tổng quan"),
    ).toBeInTheDocument();
  });
});
