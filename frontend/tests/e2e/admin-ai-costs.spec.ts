import { expect, test, type Page } from "@playwright/test";

const firstDay = "2026-12-01T00:00:00Z";
const asOf = "2026-12-10T12:00:00Z";
const admin = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Ada Admin",
  email: "admin@example.test",
  image: null,
  role: "admin",
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: true,
  onboarding_completed: true,
};
const call = {
  id: "22222222-2222-4222-8222-222222222222",
  operation_id: "33333333-3333-4333-8333-333333333333",
  sent_at: "2026-12-10T08:00:00Z",
  finished_at: "2026-12-10T08:00:01Z",
  task: "evaluation",
  interview_id: null,
  provider: "groq",
  model: "llama-3.3-70b",
  region: "",
  status: "succeeded",
  reason: "",
  cost_usd: "12.37",
  cost_vnd: "310487",
};
const fallback = {
  ...call,
  id: "44444444-4444-4444-8444-444444444444",
  sent_at: "2026-12-10T08:00:02Z",
  provider: "azure_foundry",
  model: "gpt-5-mini",
  cost_usd: null,
  cost_vnd: null,
};
const alert = {
  id: "55555555-5555-4555-8555-555555555555",
  month: firstDay,
  threshold_usd: "40",
  total_usd: "42",
  incomplete: true,
  created_at: asOf,
  withdrawn_at: null,
};

const overview = {
  generated_at: asOf,
  window: { days: 30, from: firstDay, to: asOf },
  accounts: {
    candidates: 20,
    recruiters: 3,
    locked: 0,
    new_in_window: 5,
    new_in_previous_window: 4,
  },
  applications: {
    pending: 1,
    interview_eligible: 0,
    interviewed: 0,
    approved: 0,
    rejected: 0,
    submitted_in_window: 2,
  },
  job_postings: {
    pending: 1,
    open: 2,
    intake_closed: 0,
    closed: 0,
    rejected: 0,
    submitted_in_window: 2,
  },
  interviews: {
    practice_started_in_window: 2,
    recruitment_started_in_window: 0,
    completed_in_window: 1,
    evaluation_failed: 0,
  },
  finance: {
    revenue_vnd: 0,
    successful_deposits: 0,
    coins_sold: 0,
    coins_spent: 0,
    coins_refunded: 0,
    unique_payers: 0,
    success_rate: 0,
  },
};

async function mockCosts(
  page: Page,
  { empty = false, noFx = false, role = "admin" } = {},
) {
  await page.clock.setFixedTime(new Date(asOf));
  const requests = {
    calls: [] as URLSearchParams[],
    csv: [] as URLSearchParams[],
    thresholds: [] as { usd: string | null }[],
    recalculations: 0,
  };
  const headers = {
    "access-control-allow-origin": "http://127.0.0.1:3100",
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET,PUT,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
  };
  const fx = noFx
    ? null
    : {
        vnd_per_usd: "25100",
        effective_at: firstDay,
        source: "Treasury daily rate",
      };
  const quota = {
    provider: "azure_speech",
    meter: "audio_seconds",
    period: "month",
    limit: "18000",
    used: "14400",
    period_start: firstDay,
  };

  let threshold = {
    usd: "40" as string | null,
    vnd: noFx ? null : "1004000",
    month_total_usd: "42",
    reached: true,
    history: [
      { from_usd: null, to_usd: "40", by_name: "Ada Admin", at: firstDay },
    ],
  };
  await page.route("http://localhost:8080/**", async (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const reply = (data: unknown) =>
      route.fulfill({ headers, json: { success: true, data } });
    const provider = searchParams.get("provider");
    const monthTotal = empty ? "0" : provider ? "12.37" : "42";
    switch (pathname) {
      case "/auth/me":
        return reply({ ...admin, role });
      case "/admin/overview":
        return reply(overview);
      case "/admin/ai-costs/summary":
        return reply({
          environment: "staging",
          from: firstDay,
          to: asOf,
          generated_at: asOf,
          total_usd: monthTotal,
          total_vnd: noFx ? null : provider ? "310487" : "1054200",
          counts: {
            calls: empty ? 0 : provider ? 1 : 6,
            pending: empty ? 0 : 1,
            unknown: 0,
            missing_usage: 0,
            unpriced: empty ? 0 : 1,
          },
          previous: {
            from: "2026-11-01T00:00:00Z",
            to: "2026-11-10T12:00:00Z",
            total_usd: "23.21",
            has_data: !empty,
          },
          top_driver: empty
            ? null
            : { kind: "task", key: "evaluation", delta_usd: "9.18" },
          fx,
          mixed_fx: false,
          reconciled: null,
        });
      case "/admin/ai-costs/series":
        return reply({
          buckets: Array.from({ length: 10 }, (_, index) => ({
            start: `2026-12-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
            total_usd: empty ? "0" : "4.2",
            total_vnd: noFx ? null : "105420",
            groups: [],
          })),
        });
      case "/admin/ai-costs/breakdown":
        return reply({
          rows: empty
            ? []
            : [
                {
                  key: "groq",
                  usd: "12.37",
                  vnd: noFx ? null : "310487",
                  calls: 1,
                  quantity: null,
                  meter: null,
                  unknown: 0,
                  unpriced: 0,
                },
                ...(provider
                  ? []
                  : [
                      {
                        key: "azure_foundry",
                        usd: "0",
                        vnd: null,
                        calls: 1,
                        quantity: null,
                        meter: null,
                        unknown: 0,
                        unpriced: 1,
                      },
                    ]),
              ],
        });
      case "/admin/ai-costs/calls":
        requests.calls.push(searchParams);
        return reply({
          items: empty ? [] : provider ? [call] : [fallback, call],
          total: empty ? 0 : provider ? 1 : 2,
          page: 1,
          page_size: 25,
        });
      case "/admin/ai-costs/calls/" + call.id:
        return reply({
          ...call,
          provider_request_id: "req-fixture",
          meters: [
            {
              meter: "input_tokens",
              quantity: "111",
              unit_size: 1000000,
              usd_per_unit: "3",
              cost_usd: "0.000333",
            },
            {
              meter: "output_tokens",
              quantity: "42",
              unit_size: null,
              usd_per_unit: null,
              cost_usd: null,
            },
          ],
        });
      case "/admin/ai-costs/export.csv":
        requests.csv.push(searchParams);
        return route.fulfill({
          headers,
          contentType: "text/csv",
          body: "provider,cost_usd\ngroq,12.37\n",
        });
      case "/admin/ai-costs/forecast":
        return reply({
          state: empty
            ? "no_spend_today"
            : threshold.reached
              ? "reached"
              : "ok",
          as_of: asOf,
          month_total_usd: monthTotal,
          today_usd: "2",
          hourly_rate_usd: "0.17",
          daily_rate_usd: "4",
          month_end_usd: "126",
          threshold_usd: threshold.usd,
          seconds_to_threshold: null,
          unknown_calls: 0,
          at_least: false,
          month_total_vnd: noFx ? null : "1054200",
          today_vnd: noFx ? null : "50200",
          daily_rate_vnd: noFx ? null : "100400",
          month_end_vnd: noFx ? null : "3162600",
          threshold_vnd: threshold.vnd,
        });
      case "/admin/ai-costs/threshold":
        if (request.method() === "PUT") {
          const { usd } = request.postDataJSON();
          requests.thresholds.push({ usd });
          threshold = { ...threshold, usd, reached: false, vnd: null };
        }
        return reply(threshold);
      case "/admin/ai-costs/alerts":
        return reply(empty ? [] : [alert]);
      case "/admin/ai-costs/quotas":
        return reply([quota]);
      case "/admin/ai-costs/prices":
        return reply([
          {
            id: call.id,
            provider: "groq",
            model: call.model,
            meter: "input_tokens",
            unit_size: 1000000,
            usd: "0.59",
            effective_from: firstDay,
            created_at: firstDay,
            by_name: "Ada Admin",
          },
        ]);
      case "/admin/ai-costs/prices/recalculations":
        return reply([]);
      case "/admin/ai-costs/prices/recalculate":
        requests.recalculations++;
        await new Promise((resolve) => setTimeout(resolve, 300));
        return reply({
          id: call.id,
          from: firstDay,
          provider: null,
          model: null,
          rows_changed: 2,
          total_before: "42",
          total_after: "40",
          by_name: "Ada Admin",
          created_at: asOf,
        });
      case "/admin/ai-costs/fx-rates":
        return reply(
          fx
            ? [
                {
                  ...fx,
                  id: call.id,
                  by_name: "Ada Admin",
                  created_at: firstDay,
                },
              ]
            : [],
        );
      case "/admin/ai-costs/reconciliations":
        return reply([]);
      default:
        return route.fulfill({ status: 404, headers });
    }
  });
  return requests;
}

test("admin opens the cost alert, drills into Groq, exports its calls, and saves a threshold", async ({
  page,
}) => {
  const api = await mockCosts(page);
  await page.goto("/admin/dashboard");
  await expect(
    page.getByText("AI spend reached $42.00 of the $40.00 threshold"),
  ).toBeVisible();
  await page.getByRole("link", { name: "View AI Costs" }).click();
  await expect(page.getByRole("heading", { name: "AI Costs" })).toBeVisible();
  await expect(page.getByText("4.0 / 5 hours")).toBeVisible();
  await expect(
    page.getByText("Partial data. Recorded totals may rise."),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Analysis" }).click();
  await expect(page).toHaveURL(/tab=analysis/);
  await expect(page.getByText("2 attempts on this page")).toHaveCount(2);
  await page.getByRole("button", { name: "groq", exact: true }).click();
  await expect.poll(() => api.calls.at(-1)?.get("provider")).toBe("groq");
  await expect(
    page.getByRole("combobox", { name: "Provider", exact: true }),
  ).toHaveText("groq");
  const view = page.getByRole("button", { name: /groq.*View call/ });
  await view.click();
  const detail = page.getByRole("dialog", { name: "Provider call details" });
  await expect(
    detail.getByRole("table", { name: "Billed meters" }),
  ).toContainText("No price");
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^ai-costs.*\.csv$/);
  expect(api.csv[0]?.get("provider")).toBe("groq");
  expect(api.csv[0]?.get("from")).toBe(api.calls.at(-1)?.get("from"));

  await page.getByRole("tab", { name: "Settings" }).click();
  const amount = page.getByRole("textbox", {
    name: "Monthly alert threshold (USD)",
  });
  await amount.fill("50,5");
  await page.getByRole("button", { name: "Save threshold" }).click();
  await expect(page.getByText("Use a dot for decimals")).toBeVisible();
  expect(api.thresholds).toHaveLength(0);

  await amount.fill("50.5");
  await expect(page.getByText("≈ 1,267,550 ₫")).toBeVisible();
  await page.getByRole("button", { name: "Save threshold" }).click();
  await expect(page.getByText("Threshold saved.")).toBeVisible();
  expect(api.thresholds).toEqual([{ usd: "50.5" }]);

  await amount.fill("");
  await page.getByRole("button", { name: "Save threshold" }).click();
  await expect
    .poll(() => api.thresholds)
    .toEqual([{ usd: "50.5" }, { usd: null }]);
  await page.getByRole("link", { name: "View 2026-12 spend" }).click();
  await expect(page.getByRole("tab", { name: "Analysis" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByLabel("Start date (UTC)")).toHaveValue("2026-12-01");
  await expect(page.getByLabel("End date (UTC, inclusive)")).toHaveValue(
    "2026-12-10",
  );
});

test("empty reports keep the chart hidden and explain unavailable VND", async ({
  page,
}) => {
  await mockCosts(page, { empty: true, noFx: true });
  await page.goto("/admin/ai-costs");
  await expect(page.getByText("No AI calls recorded yet")).toBeVisible();
  await expect(page.getByText("Spend over time")).toHaveCount(0);
  // Without a recorded rate the VND switch is off, so nobody lands on a page of "not available".
  await expect(
    page.getByRole("button", { name: "VND", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "USD", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("a recalculation submits once while pending", async ({ page }) => {
  const api = await mockCosts(page);
  await page.goto("/admin/ai-costs?tab=settings#recalculations");
  await page.getByRole("button", { name: "Recalculate past costs" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Recalculate from (UTC)").fill("2026-12-01");
  await dialog.getByRole("button", { name: "Confirm recalculation" }).click();
  await expect(
    dialog.getByRole("button", { name: "Recalculating…" }),
  ).toBeDisabled();
  await expect(page.getByText(/2 calls changed/)).toBeVisible();
  expect(api.recalculations).toBe(1);
});

test("a candidate is redirected from the Admin AI Costs route", async ({
  page,
}) => {
  const api = await mockCosts(page, { role: "candidate" });
  await page.goto("/admin/ai-costs");
  await expect(page).not.toHaveURL(/\/admin\/ai-costs/);
  expect(api.calls).toHaveLength(0);
});

for (const appearance of ["light", "dark", "mobile"] as const) {
  test(`all AI cost tabs fit in ${appearance} mode`, async ({
    page,
  }, testInfo) => {
    if (appearance === "mobile")
      await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({
      reducedMotion: "reduce",
      colorScheme: appearance === "dark" ? "dark" : "light",
    });
    await page.addInitScript(
      (theme) => localStorage.setItem("rolecue-theme", theme),
      appearance === "dark" ? "dark" : "light",
    );
    await mockCosts(page);
    await page.goto("/admin/ai-costs");
    await expect(page.locator("html")).toHaveClass(
      appearance === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/,
    );
    for (const [tab, text] of [
      ["Overview", "Spend over time"],
      ["Analysis", "Provider calls"],
      ["Settings", "Alert history"],
    ] as const) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      if (tab !== "Settings") {
        await expect(page.locator(".recharts-rectangle").first()).toBeVisible();
      }
      const dimensions = await page.evaluate(() => ({
        content: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
      await page.screenshot({
        fullPage: true,
        animations: "disabled",
        path: testInfo.outputPath(`${tab.toLowerCase()}.png`),
      });
    }
  });
}
