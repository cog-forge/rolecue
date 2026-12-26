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

type Totals = Partial<{
  pending: number;
  drafts: number;
  rejected: number;
  unfunded: number;
  live: number;
  closed: number;
}>;

const soon = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString();
const eligible = [3, 9, 50].map((hours) => ({
  interview_eligible: true,
  interview_deadline: soon(hours),
}));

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

// Serves the dashboard's counts the way Go filters them and records every query.
async function mockDashboard(page: Page, totals: Totals = {}) {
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
    const reply = (items: unknown[], total: number) =>
      route.fulfill({
        headers,
        json: {
          success: true,
          data: { items, pagination: { limit: 1, offset: 0, total } },
        },
      });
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
    if (url.pathname === "/recruiter/applications") {
      queries.push({ path: url.pathname, query });
      if (query.status === "pending") return reply([], totals.pending ?? 0);
      const items = totals.pending === 0 ? [] : eligible;
      return reply(items, items.length);
    }
    if (url.pathname === "/job-postings") {
      queries.push({ path: url.pathname, query });
      if (query.status === "pending") return reply([], totals.drafts ?? 0);
      if (query.status === "rejected") return reply([], totals.rejected ?? 0);
      if (query.status === "intake_closed")
        return reply([], totals.closed ?? 0);
      return reply(
        [],
        query.funded === "true" ? (totals.live ?? 0) : (totals.unfunded ?? 0),
      );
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

test("the dashboard lists what needs the recruiter and links to where to do it", async ({
  page,
}) => {
  const api = await mockDashboard(page, {
    pending: 4,
    drafts: 2,
    rejected: 1,
    unfunded: 3,
    live: 5,
    closed: 1,
  });
  await page.goto("/recruiter/dashboard");

  await expect(
    page.getByRole("heading", { level: 1, name: "Dashboard" }),
  ).toBeVisible();
  const list = page.getByRole("list", { name: /need your attention/ });
  await expect(list.getByText("CVs awaiting review")).toBeVisible();
  await expect(list.getByText("Approved, waiting for funding")).toBeVisible();
  // Two of the three eligible deadlines are inside the next 24 hours.
  const deadlines = list
    .getByText("Interview deadlines in the next 24 hours")
    .locator("xpath=ancestor::li");
  await expect(deadlines).toContainText("2");
  await expect(deadlines).toContainText("Earliest:");
  await expect(page.getByRole("link", { name: /Live postings/ })).toBeVisible();
  expect(
    api.queries.some(
      ({ path, query }) =>
        path === "/job-postings" &&
        query.status === "open" &&
        query.funded === "false",
    ),
  ).toBe(true);

  await list.getByRole("link", { name: /Fund & publish/ }).click();
  await expect(page).toHaveURL(/\/recruiter\/job-postings\?status=approved/);
  await expect(page.getByRole("combobox", { name: "Status" })).toHaveText(
    "Needs funding",
  );
});

test("the dashboard compares this period with the previous one and can change the period", async ({
  page,
}) => {
  const api = await mockDashboard(page, { pending: 2 });
  await page.goto("/recruiter/dashboard");
  const received = page
    .getByText("Applications received", { exact: true })
    .locator("xpath=ancestor::div[1]");
  await expect(received).toContainText(/50(\.0)?% up/);
  await expect(received).toContainText("Previous 30 days: 8");
  await expect(
    page.getByRole("heading", { name: "Top postings" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pipeline" })).toBeVisible();

  const from = new Date();
  from.setDate(from.getDate() - 6);
  await page
    .getByLabel("From")
    .fill(
      `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-${String(from.getDate()).padStart(2, "0")}`,
    );
  await expect(received).toContainText("Previous 7 days: 8");
  expect(
    api.queries.some(
      ({ path, query }) =>
        path === "/recruiter/overview" &&
        Boolean(query.from) &&
        Boolean(query.to),
    ),
  ).toBe(true);
});

test("a CV row opens the review inbox on the awaiting-review filter", async ({
  page,
}) => {
  await mockDashboard(page, { pending: 2 });
  await page.goto("/recruiter/dashboard");
  await page.getByRole("link", { name: /Review CVs/ }).click();
  await expect(page).toHaveURL(/\/recruiter\/applications\?status=pending/);
});

test("with nothing to do the dashboard says so and offers a new posting", async ({
  page,
}) => {
  await mockDashboard(page, { pending: 0 });
  await page.goto("/recruiter/dashboard");
  await expect(page.getByText("You're all caught up")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Create a job posting" }),
  ).toHaveAttribute("href", "/recruiter/job-postings/new");
});

test("the recruiter workspace opens on the dashboard at 390px without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDashboard(page, { pending: 12, drafts: 1, unfunded: 2 });
  await page.goto("/recruiter");
  await expect(page).toHaveURL(/\/recruiter\/dashboard/);
  await expect(page.getByRole("link", { name: /Review CVs/ })).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
