import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminRevenueView } from "@/features/admin/billing/components/admin-revenue-view";
import type { RevenueReport } from "@/features/admin/billing/schemas/billing-schema";
import { octoberReport } from "../fixtures/revenue-report";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));

// Radix Select calls scrollIntoView when it opens; jsdom does not implement it.
if (!HTMLElement.prototype.scrollIntoView)
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: () => {},
  });

// 27/10/2026 15:00 in Vietnam.
const NOW = new Date("2026-10-27T08:00:00Z");

async function chooseOption(label: string, name: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), {
    key: "ArrowDown",
  });
  fireEvent.keyDown(await screen.findByRole("option", { name }), {
    key: "Enter",
  });
}

function lastParams() {
  const calls = mocks.get.mock.calls.filter(
    ([url]) => url === "/admin/billing/revenue-report",
  );
  return calls.at(-1)?.[1]?.params as Record<string, unknown> | undefined;
}

function respondWith(report: RevenueReport) {
  mocks.get.mockImplementation((url: string) =>
    url === "/admin/billing/revenue-report"
      ? Promise.resolve({ data: { success: true, data: report } })
      : Promise.reject(new Error(`Unhandled: ${url}`)),
  );
}

function renderView() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={queryClient}>
      <AdminRevenueView />
    </QueryClientProvider>,
  );
}

describe("AdminRevenueView", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    respondWith(octoberReport);
  });

  it("opens on this month against the same days last year", async () => {
    renderView();

    expect(
      screen.getByRole("heading", { level: 1, name: "Revenue" }),
    ).toBeInTheDocument();
    await screen.findByRole("region", { name: "Headline figures" });
    expect(lastParams()).toEqual({
      date_from: "2026-10-01T00:00:00+07:00",
      date_to: "2026-10-28T00:00:00+07:00",
      compare: "previous_year",
    });
  });

  it("shows each headline figure with its change", async () => {
    renderView();

    const kpis = await screen.findByRole("region", {
      name: "Headline figures",
    });
    const revenue = within(kpis).getByRole("group", { name: "Revenue" });
    expect(revenue).toHaveTextContent("$2,000.00");
    expect(revenue).toHaveTextContent("33%");
    expect(revenue).toHaveTextContent("+$500.00");

    const payers = within(kpis).getByRole("group", { name: "Paying users" });
    expect(payers).toHaveTextContent("2");
    expect(payers).toHaveTextContent("No change");

    expect(
      within(kpis).getByRole("group", { name: "Average order" }),
    ).toHaveTextContent("−$83.34");
    expect(
      within(kpis).getByRole("group", { name: "Payment success" }),
    ).toHaveTextContent("16.7 pts");
  });

  it("says New when there is nothing to compare with", async () => {
    respondWith({
      ...octoberReport,
      comparison: { ...octoberReport.comparison, revenue_usd_cents: 0 },
    });
    renderView();

    const revenue = await screen.findByRole("group", { name: "Revenue" });
    expect(revenue).toHaveTextContent("New");
  });

  it("switches the comparison mode", async () => {
    renderView();
    await screen.findByRole("region", { name: "Headline figures" });

    await chooseOption("Compare with", "Previous period");
    await waitFor(() =>
      expect(lastParams()).toMatchObject({ compare: "previous_period" }),
    );
  });

  it("explains where the money came from and coin activity", async () => {
    renderView();

    const mix = await screen.findByRole("region", {
      name: "Where revenue came from",
    });
    expect(within(mix).getByText("Recruiters")).toBeInTheDocument();
    expect(within(mix).getByText("Candidates")).toBeInTheDocument();
    expect(within(mix).getByText("Standard")).toBeInTheDocument();

    const coins = screen.getByRole("region", { name: "Coins" });
    expect(within(coins).getByText("Interview slots")).toBeInTheDocument();
    expect(within(coins).getByText("Practice interviews")).toBeInTheDocument();
    expect(within(coins).getByText("Avatar storage")).toBeInTheDocument();

    expect(
      screen.queryByRole("region", { name: "Coins users still hold" }),
    ).toBeNull();
  });

  it("keeps the frame and offers a retry when the report fails", async () => {
    mocks.get.mockRejectedValue(new Error("Network Error"));
    renderView();

    expect(
      await screen.findByText("Couldn't load the revenue report."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Revenue" }),
    ).toBeInTheDocument();
  });

  it("disables Recharts accessibilityLayer focus traps on the trend chart", async () => {
    renderView();

    const trend = await screen.findByRole("region", {
      name: "Revenue over time",
    });
    expect(trend.querySelector('[role="application"]')).toBeNull();
    expect(trend.querySelector('svg[tabindex="0"]')).toBeNull();
  });

  it("exports revenue, average order, trend, and coin packs in USD dollars rather than raw cents", async () => {
    let exportedBlob: Blob | null = null;
    const createObjectURL = vi.fn((blob: Blob) => {
      exportedBlob = blob;
      return "blob:revenue-csv";
    });
    const revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    try {
      renderView();
      await screen.findByRole("region", { name: "Headline figures" });

      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));

      expect(exportedBlob).not.toBeNull();
      const csv = await exportedBlob!.text();
      expect(csv).toContain('"Revenue (USD)","2000.00","1500.00"');
      expect(csv).toContain('"Average order (USD)","666.66","750.00"');
      expect(csv).toContain('"5 Oct 2026","1000.00","5 Oct 2025","0.00"');
      expect(csv).toContain('"Standard","1000.00","1000.00","1"');
      expect(csv).toContain('"Starter","1000.00","500.00","2"');
      expect(csv).not.toContain("200000");
      expect(csv).not.toContain("66666");
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });
});
