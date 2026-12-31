import { expect, test, type Page, type Route } from "@playwright/test";

const candidate = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Cam Candidate",
  email: "cand@example.com",
  image: null,
  role: "candidate",
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: true,
  onboarding_completed: true,
};
const headers = {
  "access-control-allow-origin": "http://127.0.0.1:3100",
  "access-control-allow-credentials": "true",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "Content-Type",
};

const applicationId = "cccccccc-cccc-4ccc-8ccc-000000000001";
const practiceId = "bbbbbbbb-bbbb-4bbb-8bbb-000000000001";
const recruitmentId = "bbbbbbbb-bbbb-4bbb-8bbb-000000000002";

// Mirrors one row of GET /interviews (snake_case). Practice rows carry the Role Profile title;
// recruitment rows carry the Job Posting title and the Application they belong to.
function item(over: Record<string, unknown>) {
  return {
    id: practiceId,
    type: "practice",
    started_at: "2026-10-10T08:00:00Z",
    completed_at: "2026-10-10T08:30:00Z",
    evaluation_status: "completed",
    status: "completed",
    score: 82,
    role_profile_title: "Frontend Developer",
    job_posting_title: null,
    application_id: null,
    ...over,
  };
}

const practiceRow = item({});
const recruitmentRow = item({
  id: recruitmentId,
  type: "recruitment",
  score: 74,
  role_profile_title: "Backend Role",
  job_posting_title: "Backend Engineer",
  application_id: applicationId,
});

function paddedId(i: number) {
  return `bbbbbbbb-bbbb-4bbb-8bbb-${String(i).padStart(12, "0")}`;
}

function respond(route: Route, data: unknown, status = 200) {
  return route.fulfill({
    status,
    headers,
    json: status === 200 ? { success: true, data } : data,
  });
}

const roleId = (title: string, titles: string[]) =>
  `dddddddd-dddd-4ddd-8ddd-${String(titles.indexOf(title) + 1).padStart(12, "0")}`;

// Serves GET /interviews and GET /interviews/practice-roles the way Go does: the filters, the page and the page
// size come from the query string, and rows are newest first as they are given here.
async function mockHistory(page: Page, rows: ReturnType<typeof item>[]) {
  const titles = [
    ...new Set(
      rows
        .filter((row) => row.type === "practice")
        .map((row) => row.role_profile_title),
    ),
  ];
  await page.route("http://localhost:8080/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    if (url.pathname === "/auth/me") return respond(route, candidate);
    const pageNumber = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "20");
    const start = (pageNumber - 1) * pageSize;
    const paged = (all: unknown[], more = {}) =>
      respond(route, {
        items: all.slice(start, start + pageSize),
        total: all.length,
        page: pageNumber,
        page_size: pageSize,
        ...more,
      });
    if (url.pathname === "/interviews/practice-roles") {
      const roles = titles.map((title) => {
        const sessions = rows.filter(
          (row) => row.type === "practice" && row.role_profile_title === title,
        );
        return {
          role_profile_id: roleId(title, titles),
          title,
          seniority_level: "junior",
          session_count: sessions.length,
          last_started_at: sessions[0]!.started_at,
          best_score: Math.max(...sessions.map((row) => row.score)),
          latest_score: sessions[0]!.score,
        };
      });
      return paged(roles, {
        session_total: rows.filter((row) => row.type === "practice").length,
      });
    }
    if (url.pathname === "/interviews" && request.method() === "GET") {
      const type = url.searchParams.get("type");
      const role = url.searchParams.get("role_profile_id");
      return paged(
        rows.filter(
          (row) =>
            (!type || row.type === type) &&
            (!role || roleId(row.role_profile_title, titles) === role),
        ),
      );
    }
    return respond(route, { code: "NOT_FOUND", message: "unmocked" }, 404);
  });
}

test("practice is grouped by role, with the sessions of the last one open", async ({
  page,
}) => {
  await mockHistory(page, [
    practiceRow,
    item({ id: paddedId(3), role_profile_title: "Go Developer", score: 40 }),
    recruitmentRow,
  ]);
  await page.goto("/history");

  await expect(
    page.getByRole("heading", { level: 1, name: "Interview History" }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Practice 2" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const sessions = page.getByRole("list", {
    name: "Practice sessions of Frontend Developer",
  });
  await expect(sessions).toContainText("82.00 / 100");
  await expect(
    sessions.getByRole("link", { name: /^Open report of Frontend Developer/ }),
  ).toHaveAttribute("href", `/reports/${practiceId}`);

  await page.getByRole("button", { name: /^Go Developer/ }).click();
  await expect(
    page.getByRole("list", { name: "Practice sessions of Go Developer" }),
  ).toContainText("40.00 / 100");
  await expect(page.getByText("Backend Engineer")).toHaveCount(0);
});

test("company interviews have their own tab, kept in the URL, and never show a score", async ({
  page,
}) => {
  await mockHistory(page, [practiceRow, recruitmentRow]);
  await page.goto("/history");
  await page.getByRole("tab", { name: "Company interviews 1" }).click();

  await expect(page).toHaveURL(/\/history\?type=recruitment$/);
  const row = page
    .getByRole("list", { name: "Your company interviews" })
    .getByRole("listitem");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Backend Engineer");
  await expect(row).toContainText("Completed");
  await expect(row).not.toContainText("/ 100");
  await expect(
    row.getByRole("link", { name: "View application" }),
  ).toHaveAttribute("href", `/applications/${applicationId}`);
  await expect(row.getByText(/transcript|recording|video|audio/i)).toHaveCount(
    0,
  );
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Practice 1" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a role with many sessions shows three, then all of them", async ({
  page,
}) => {
  await mockHistory(
    page,
    Array.from({ length: 5 }, (_, i) => item({ id: paddedId(i + 1) })),
  );
  await page.goto("/history");
  const sessions = page
    .getByRole("list", { name: "Practice sessions of Frontend Developer" })
    .getByRole("listitem");
  await expect(sessions).toHaveCount(3);
  await page.getByRole("button", { name: "Show all 5 sessions" }).click();
  await expect(sessions).toHaveCount(5);
});

test("pagination moves between pages of roles", async ({ page }) => {
  await mockHistory(
    page,
    Array.from({ length: 12 }, (_, i) =>
      item({
        id: paddedId(i + 1),
        role_profile_title: `Role ${String(i + 1).padStart(2, "0")}`,
      }),
    ),
  );
  await page.goto("/history");
  await expect(page.getByText("1–10 of 12 · Page 1 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page).toHaveURL(/\/history\?page=2$/);
  await expect(page.getByRole("button", { name: /^Role 1[12]/ })).toHaveCount(
    2,
  );
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
});

test("a tab with no interviews says what to do", async ({ page }) => {
  await mockHistory(page, [practiceRow]);
  await page.goto("/history?type=recruitment");
  await expect(
    page.getByRole("heading", {
      name: "You have no recruitment interviews yet.",
    }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Find jobs" })).toBeVisible();
});
