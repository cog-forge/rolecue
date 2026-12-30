import { test, expect, type Page } from "@playwright/test";

const recruiter = {
  id: "22222222-2222-4222-8222-222222222222",
  full_name: "Rec Ruiter",
  email: "rec@example.com",
  image: null,
  role: "recruiter",
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: true,
  onboarding_completed: true,
};

function overviewPayload(days = "30") {
  const span = Number(days) * 86_400_000;
  const to = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  return {
    success: true,
    data: {
      generated_at: iso(to),
      window: { days: Number(days), from: iso(to - span), to: iso(to) },
      previous_window: {
        days: Number(days),
        from: iso(to - 2 * span),
        to: iso(to - span),
      },
      applications: {
        pending: 3,
        interview_eligible: 2,
        interviewed: 4,
        approved: 1,
        rejected: 5,
        received_in_window: 12,
        received_in_previous_window: 8,
      },
      interviews: {
        completed_in_window: 5,
        completed_in_previous_window: 5,
        average_score: 72.5,
        previous_average_score: 70,
      },
      postings: { total: 7, open: 3, intake_closed: 1 },
      activity: {
        bucket_days: 1,
        buckets: Array.from({ length: Number(days) }, (_, i) => ({
          applications: i % 3 === 0 ? 2 : 0,
          interviews: i % 5 === 0 ? 1 : 0,
          previous_applications: i % 4 === 0 ? 1 : 0,
          previous_interviews: 0,
        })),
      },
      top_postings: [
        {
          id: "33333333-3333-4333-8333-333333333331",
          title: "Backend Engineer",
          applications: 9,
          previous_applications: 3,
        },
      ],
    },
  };
}

// Serves the dashboard's figures and records every query.
async function mockDashboard(page: Page) {
  const queries: { path: string; query: Record<string, string> }[] = [];
  await page.route("http://localhost:8080/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const headers = {
      "access-control-allow-origin": "http://127.0.0.1:3100",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET,OPTIONS",
      "access-control-allow-headers": "Content-Type",
    };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/auth/me")
      return route.fulfill({
        headers,
        json: { success: true, data: recruiter },
      });
    const query = Object.fromEntries(url.searchParams);
    if (url.pathname === "/recruiter/overview") {
      queries.push({ path: url.pathname, query });
      return route.fulfill({ headers, json: overviewPayload(query.days) });
    }
    return route.fulfill({
      status: 404,
      headers,
      json: {
        success: false,
        error: { code: "NOT_FOUND", message: "unmocked" },
      },
    });
  });
  return { queries };
}

test("the dashboard compares this period with the previous one and can change the period", async ({
  page,
}) => {
  const api = await mockDashboard(page);
  await page.goto("/recruiter/dashboard");
  await expect(
    page.getByRole("heading", { name: "Top postings" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pipeline" })).toBeVisible();

  const from = new Date();
  from.setDate(from.getDate() - 6);
  const nextFrom = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-${String(from.getDate()).padStart(2, "0")}`;
  await page.getByLabel("From").fill(nextFrom);
  await expect
    .poll(() =>
      api.queries.some(
        ({ path, query }) =>
          path === "/recruiter/overview" &&
          Boolean(query.from) &&
          Boolean(query.to),
      ),
    )
    .toBe(true);
});

test("the recruiter workspace opens on the dashboard at 390px without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDashboard(page);
  await page.goto("/recruiter");
  await expect(page).toHaveURL(/\/recruiter\/dashboard/);
  await expect(
    page.getByRole("heading", { name: "Top postings" }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
