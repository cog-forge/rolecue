import { test, expect, type Page } from "@playwright/test";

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
const goId = "33333333-3333-4333-8333-333333333333";
const closedId = "44444444-4444-4444-8444-444444444444";
const postings = [
  {
    id: goId,
    title: "Go Backend Engineer",
    company_name: "Acme",
    location: "Hanoi",
    employment_type: "Full-time",
    salary_min: 10_000_000,
    salary_max: 20_000_000,
    salary_currency: "VND",
    seniority_level: "senior",
    created_at: "2026-10-12T08:00:00Z",
  },
  {
    id: closedId,
    title: "React Developer",
    company_name: "Beta",
    location: "Da Nang",
    employment_type: "Contract",
    salary_min: null,
    salary_max: null,
    salary_currency: "USD",
    seniority_level: "junior",
    created_at: "2026-10-10T08:00:00Z",
  },
];

async function mockBoard(
  page: Page,
  alreadyApplied = false,
  role: "candidate" | "recruiter" | "admin" = "candidate",
) {
  const listQueries: URLSearchParams[] = [];
  const boardCalls: string[] = [];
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
        json: { success: true, data: { ...candidate, role } },
      });
    if (url.pathname.startsWith("/job-board")) boardCalls.push(url.pathname);
    if (url.pathname === "/job-board") {
      listQueries.push(url.searchParams);
      const search = url.searchParams.get("search")?.toLowerCase() ?? "";
      const currency = url.searchParams.get("salary_currency");
      const items = postings.filter(
        (p) =>
          p.title.toLowerCase().includes(search) &&
          (!currency || p.salary_currency === currency),
      );
      return route.fulfill({
        headers,
        json: {
          success: true,
          data: {
            items,
            pagination: { limit: 20, offset: 0, total: items.length },
          },
        },
      });
    }
    if (url.pathname === `/job-board/${goId}`)
      return route.fulfill({
        headers,
        json: {
          success: true,
          data: {
            ...postings[0],
            company_website: "https://acme.example.com",
            interview_duration: 30,
            raw_text: "We build reliable APIs in Go.",
            requirements: [
              { name: "Go", target: "programming_language", type: "required" },
              { name: "Kubernetes", target: "tool", type: "preferred" },
            ],
            already_applied: alreadyApplied,
            application_id: alreadyApplied
              ? "77777777-7777-4777-8777-777777777777"
              : null,
          },
        },
      });
    // Closed intake looks exactly like a missing posting.
    return route.fulfill({
      status: 404,
      headers,
      json: {
        success: false,
        error: {
          code: "JOB_POSTING_NOT_FOUND",
          message: "job posting not found",
        },
      },
    });
  });
  return { listQueries, boardCalls };
}

test("on a wide screen the board opens the selected posting beside the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await mockBoard(page);
  await page.goto("/jobs");

  const panel = page.getByRole("complementary", {
    name: "Selected job posting",
  });
  // With nothing selected, the first result is open.
  await expect(
    panel.getByRole("heading", { level: 2, name: "Go Backend Engineer" }),
  ).toBeVisible();
  await expect(panel.getByText("We build reliable APIs in Go.")).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Apply with your CV" }),
  ).toBeVisible();
  await expect(panel.getByRole("list", { name: "Required" })).toContainText(
    "Go",
  );

  // Selecting another card changes the URL only; the list is not fetched again.
  const listCalls = api.listQueries.length;
  await page.getByRole("link", { name: "React Developer" }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs\\?job=${closedId}$`));
  await expect(
    panel.getByRole("heading", { name: "This posting is no longer available" }),
  ).toBeVisible();
  expect(api.listQueries).toHaveLength(listCalls);

  await page.goBack();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(
    panel.getByRole("heading", { level: 2, name: "Go Backend Engineer" }),
  ).toBeVisible();
});

test("on a phone a candidate searches the board, opens a posting and comes back to the same results", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await mockBoard(page);
  await page.goto("/jobs");

  await expect(
    page.getByRole("heading", { level: 1, name: "Job Board" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "React Developer" }),
  ).toBeVisible();

  const search = page.getByRole("search", { name: "Search open job postings" });
  await search.getByLabel("Job title").fill("go");
  // Enter searches at once and leaves a step in the history; typing alone only updates the list.
  await search.getByLabel("Job title").press("Enter");
  await expect(page).toHaveURL(/\/jobs\?q=go$/);
  await expect(page.getByRole("link", { name: "React Developer" })).toHaveCount(
    0,
  );
  expect(api.listQueries.at(-1)?.get("search")).toBe("go");

  await page.getByRole("link", { name: "Go Backend Engineer" }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${goId}\\?back=q%3Dgo$`));
  await expect(
    page.getByRole("heading", { level: 1, name: "Go Backend Engineer" }),
  ).toBeVisible();
  await expect(page.getByText("We build reliable APIs in Go.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply with your CV" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Back to Job Board" }).click();
  await expect(page).toHaveURL(/\/jobs\?q=go$/);
  await expect(search.getByLabel("Job title")).toHaveValue("go");
});

test("a candidate filters by salary in one currency", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await mockBoard(page);
  await page.goto("/jobs");
  await expect(page.getByText("10,000,000 – 20,000,000 VND")).toBeVisible();

  const sort = page.getByRole("combobox", { name: "Sort by", exact: true });
  const salary = page.getByRole("button", { name: /^Salary:/ });
  await salary.click();
  const dong = page.getByRole("group", { name: "Paid in VND" });
  await dong.getByRole("button", { name: "Any amount" }).click();
  await expect(page).toHaveURL(/\/jobs\?salaryCurrency=VND$/);
  await expect(page.getByRole("link", { name: "React Developer" })).toHaveCount(
    0,
  );

  // The panel stays open, so the amount can follow at once.
  await dong.getByRole("button", { name: "From 10,000,000 VND" }).click();
  await page.keyboard.press("Escape");
  await sort.click();
  await page.getByRole("option", { name: "Highest salary" }).click();
  await expect(page).toHaveURL(
    /\?salaryCurrency=VND&minSalary=10000000&sort=salary_desc$/,
  );
  await expect
    .poll(() => {
      const last = api.listQueries.at(-1);
      return ["salary_currency", "min_salary", "sort"].map((key) =>
        last?.get(key),
      );
    })
    .toEqual(["VND", "10000000", "salary_desc"]);

  // Amounts are never compared across currencies, so leaving the currency leaves both.
  await page
    .getByRole("button", { name: "Remove filter: From 10,000,000 VND" })
    .click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(sort).toHaveText("Newest first");
});

test("a saved job stays in its own list after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockBoard(page);
  await page.goto("/jobs");
  await page
    .getByRole("list", { name: /Open job postings/ })
    .getByRole("button", { name: "Save Go Backend Engineer" })
    .click();
  await page.getByRole("radio", { name: "Saved jobs (1)" }).click();
  await expect(page).toHaveURL(/\/jobs\?view=saved$/);
  await page.reload();
  const saved = page.getByRole("list", { name: "Saved jobs" });
  await expect(
    saved.getByRole("link", { name: "Go Backend Engineer" }),
  ).toBeVisible();
  await saved
    .getByRole("button", { name: "Remove Go Backend Engineer from saved jobs" })
    .click();
  await expect(
    page.getByRole("heading", { name: "No saved jobs yet" }),
  ).toBeVisible();
});

test("browser Back and Forward move between searches", async ({ page }) => {
  await mockBoard(page);
  await page.goto("/jobs");
  await expect(
    page.getByRole("link", { name: "React Developer" }),
  ).toBeVisible();
  const search = page.getByRole("search", { name: "Search open job postings" });
  await search.getByLabel("Job title").fill("go");
  // Enter searches at once and leaves a step in the history; typing alone only updates the list.
  await search.getByLabel("Job title").press("Enter");
  await expect(page.getByRole("link", { name: "React Developer" })).toHaveCount(
    0,
  );

  await page.goBack();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(
    page.getByRole("link", { name: "React Developer" }),
  ).toBeVisible();
  await expect(search.getByLabel("Job title")).toHaveValue("");

  await page.goForward();
  await expect(page).toHaveURL(/\/jobs\?q=go$/);
  await expect(page.getByRole("link", { name: "React Developer" })).toHaveCount(
    0,
  );
  await expect(search.getByLabel("Job title")).toHaveValue("go");
});

for (const [role, home] of [
  ["recruiter", /\/recruiter\/dashboard$/],
  ["admin", /\/admin\/dashboard$/],
] as const)
  test(`a ${role} never reaches the board or its apply action`, async ({
    page,
  }) => {
    const api = await mockBoard(page, false, role);
    for (const path of ["/jobs", `/jobs/${goId}`]) {
      await page.goto(path);
      await expect(page).toHaveURL(home);
      await expect(page.getByRole("button", { name: /apply/i })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Job Board" })).toHaveCount(
        0,
      );
    }
    expect(api.boardCalls).toEqual([]);
  });

test("a posting the candidate already applied to shows Applied", async ({
  page,
}) => {
  await mockBoard(page, true);
  await page.goto(`/jobs/${goId}`);
  await expect(
    page.getByRole("link", { name: "Applied · View application" }),
  ).toHaveAttribute(
    "href",
    "/applications/77777777-7777-4777-8777-777777777777",
  );
  await expect(
    page.getByText("You already applied to this posting."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply with your CV" }),
  ).toHaveCount(0);
});

test("a closed or removed posting explains it is no longer available", async ({
  page,
}) => {
  await mockBoard(page);
  await page.goto(`/jobs/${closedId}`);
  await expect(
    page.getByRole("heading", { name: "This posting is no longer available" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /apply/i })).toHaveCount(0);
  await page.getByRole("link", { name: "Browse open postings" }).click();
  await expect(page).toHaveURL(/\/jobs$/);
});

test("in Vietnamese the board and posting speak Vietnamese while posting data stays as stored", async ({
  page,
}) => {
  await page
    .context()
    .addCookies([
      { name: "NEXT_LOCALE", value: "vi", url: "http://127.0.0.1:3100" },
    ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBoard(page);
  await page.goto("/jobs");

  await expect(
    page.getByRole("heading", { level: 1, name: "Bảng tin tuyển dụng" }),
  ).toBeVisible();
  const search = page.getByRole("search", {
    name: "Tìm tin tuyển dụng đang mở",
  });
  await expect(search.getByLabel("Việc làm, công ty, kỹ năng")).toBeVisible();
  await expect(search.getByRole("combobox", { name: "Sắp xếp" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "React Developer" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Go Backend Engineer" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Go Backend Engineer" }),
  ).toBeVisible();
  await expect(page.getByText("We build reliable APIs in Go.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ứng tuyển bằng CV của bạn" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Quay lại bảng tin tuyển dụng" }),
  ).toBeVisible();
});
