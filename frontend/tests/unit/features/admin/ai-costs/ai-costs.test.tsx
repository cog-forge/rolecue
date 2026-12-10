import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { aiCosts } from "@/features/admin/ai-costs/api/ai-costs";
import { AiCostAlertBanner } from "@/features/admin/ai-costs/components/ai-cost-alert-banner";
import {
  forecastLabel,
  quotaLabel,
} from "@/features/admin/ai-costs/components/overview";
import { utcDay } from "@/features/admin/ai-costs/lib/dates";
import {
  formatUsd,
  formatVnd,
  scaleDecimal,
} from "@/features/admin/ai-costs/lib/money";
import {
  forecastSchema,
  summarySchema,
} from "@/features/admin/ai-costs/schemas/ai-costs-schema";
import {
  reconciliationForm,
  thresholdForm,
} from "@/features/admin/ai-costs/schemas/forms";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ apiClient: { get } }));

const time = "2026-12-10T12:00:00Z";
const summary = {
  environment: "staging",
  from: time,
  to: time,
  generated_at: time,
  total_usd: "0.00246",
  total_vnd: null,
  top_driver: null,
  fx: null,
  mixed_fx: false,
  reconciled: null,
  counts: { calls: 4, unknown: 1, pending: 0, missing_usage: 0, unpriced: 0 },
  previous: { from: time, to: time, total_usd: "0", has_data: false },
};
const forecast = forecastSchema.parse({
  state: "ok",
  as_of: time,
  today_usd: "2",
  hourly_rate_usd: "0.16667",
  daily_rate_usd: "4",
  month_total_usd: "40",
  threshold_usd: "50",
  month_end_usd: "126",
  seconds_to_threshold: 216_000,
  unknown_calls: 0,
  at_least: false,
  month_total_vnd: null,
  today_vnd: null,
  daily_rate_vnd: null,
  month_end_vnd: null,
  threshold_vnd: null,
});
const testClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

afterEach(() => get.mockReset());

describe("AI cost reports", () => {
  it("keeps tiny amounts visible and rounds only for display", () => {
    expect(formatUsd("0.00246")).toBe("< $0.01");
    expect(formatUsd("1234.5")).toBe("$1,234.50");
    expect(formatUsd("0")).toBe("$0.00");
    expect(formatUsd("9007199254740993.995")).toBe("$9,007,199,254,740,994.00");
    expect(formatVnd(null)).toBe("VND not available");
    expect(formatVnd("0.4")).toBe("< ₫1");
    expect(formatVnd("1234567.8")).toBe("≈ ₫1,234,568");
    expect(scaleDecimal("50.5", "25400")).toBe("1282700");
    expect(formatUsd(scaleDecimal("150", "1000000", 1000000n))).toBe("$150.00");
  });

  it("sends the selected scope and accepts null FX and cost drivers", async () => {
    const params = { provider: "groq", from: "2026-12-01", to: time };
    get.mockResolvedValueOnce({ data: { success: true, data: summary } });

    expect(summarySchema.parse(summary).total_vnd).toBeNull();
    await expect(
      testClient().fetchQuery(aiCosts.summary(params)),
    ).resolves.toEqual(summary);
    expect(get).toHaveBeenCalledWith(
      "/admin/ai-costs/summary",
      expect.objectContaining({ params }),
    );
  });

  it.each([
    ["ok", "2d 12h to threshold at today’s pace"],
    ["reached", "Threshold reached"],
    ["no_spend_today", "No spend today; time to threshold not estimated"],
    ["not_this_month", "Not expected to reach it this month"],
    ["missing_price", "Not enough data: a price is missing"],
  ] as const)("labels the %s forecast", (state, label) => {
    expect(forecastLabel({ ...forecast, state })).toBe(label);
  });

  it("shows the bound and monthly allowance in human-readable units", () => {
    expect(
      forecastLabel({ ...forecast, at_least: true, unknown_calls: 3 }),
    ).toBe("At most 2d 12h to threshold");
    expect(
      quotaLabel({
        provider: "azure_speech",
        meter: "audio_seconds",
        period: "month",
        used: "14400",
        limit: "18000",
        period_start: time,
      }),
    ).toBe("4.0 / 5 hours");
  });
});

describe("AI cost settings", () => {
  it("keeps thresholds in USD and flags decimal commas", () => {
    expect(thresholdForm.parse({ usd: "" }).usd).toBe("");
    expect(thresholdForm.safeParse({ usd: "0" }).success).toBe(false);
    expect(
      thresholdForm.safeParse({ usd: "50,5" }).error?.issues[0]?.message,
    ).toBe("Use a dot for decimals");
  });

  it("requires the comparison rate for a bill in VND", () => {
    const bill = {
      provider: "azure_speech",
      resource: "test",
      source: "invoice",
      period_start: "2026-12-01",
      period_end: "2026-12-31",
      amount: "1234000",
      vnd_per_usd: "",
      environment_only: false,
      difference_reason: "",
    };
    expect(
      reconciliationForm.safeParse({ ...bill, currency: "VND" }).error
        ?.issues[0]?.path,
    ).toEqual(["vnd_per_usd"]);
    expect(
      reconciliationForm.safeParse({
        ...bill,
        currency: "VND",
        vnd_per_usd: "25400",
      }).success,
    ).toBe(true);
    expect(
      reconciliationForm.safeParse({ ...bill, currency: "USD" }).success,
    ).toBe(true);
  });
});

describe("admin cost alert", () => {
  const currentMonth = utcDay(Date.now()).slice(0, 7) + "-01T00:00:00Z";
  const alert = {
    id: "11111111-1111-4111-8111-111111111111",
    month: currentMonth,
    threshold_usd: "50",
    total_usd: "50.5",
    incomplete: true,
    created_at: currentMonth,
    withdrawn_at: null,
  };

  async function renderBanner(data: unknown) {
    get.mockResolvedValueOnce({ data: { success: true, data } });
    const client = testClient();
    await client.prefetchQuery(aiCosts.alerts());
    return render(
      <QueryClientProvider client={client}>
        <AiCostAlertBanner />
      </QueryClientProvider>,
    );
  }

  it("links the active alert and warns about partial totals", async () => {
    await renderBanner([alert]);
    expect(
      screen.getByText("AI spend reached $50.50 of the $50.00 threshold"),
    ).toBeVisible();
    expect(screen.getByText(/may still rise/)).toBeVisible();
    expect(screen.getByRole("link", { name: "View AI Costs" })).toHaveAttribute(
      "href",
      "/admin/ai-costs",
    );
  });

  it("skips withdrawn alerts", async () => {
    await renderBanner([{ ...alert, withdrawn_at: currentMonth }]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
