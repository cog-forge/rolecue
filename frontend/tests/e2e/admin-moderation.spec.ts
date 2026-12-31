import { test, expect, type Page } from "@playwright/test";

const admin = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Ada Admin",
  email: "admin@example.com",
  image: null,
  role: "admin",
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: true,
  onboarding_completed: true,
};
const postingId = "33333333-3333-4333-8333-333333333333";
const recruiter = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Rec Ruiter",
  email: "rec@example.com",
};

// Two problems and one unchecked rule; the other eleven pass. Rule 10 was retired.
function reviewResult(language: string) {
  const results: Record<string, [status: string, suggestion: string]> = {
    "JP-08": ["violation", "State the salary range in the JD."],
    "JP-09": ["warning", "Describe the duties."],
    "JP-10": ["unchecked", ""],
  };
  const severity = (rule: number) =>
    [1, 2, 3, 4, 5, 12, 14].includes(rule)
      ? "block"
      : rule === 15
        ? "advice"
        : "must_fix";
  return {
    recommendation: "reject_recommended",
    summary: "The salary in the posting is not the one in the JD.",
    language,
    policy_version: "1.1",
    policy_checks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15].map(
      (rule) => {
        const rule_id = `JP-${String(rule).padStart(2, "0")}`;
        const [status, suggestion] = results[rule_id] ?? ["pass", ""];
        return {
          rule_id,
          severity: severity(rule),
          status,
          evidence: rule_id === "JP-09" ? "Details in the interview" : "",
          suggestion,
        };
      },
    ),
    field_comparison: [
      ["title", "Go Backend Engineer", "Go Backend Engineer", "match"],
      ["seniority_level", "senior", "", "not_in_jd"],
      ["salary", "1500 - 2500 USD", "1000 - 2000 USD", "mismatch"],
      ["location", "Ho Chi Minh City", "TP.HCM", "match"],
      ["employment_type", "Full-time", "Full-time", "match"],
      ["company", "", "", "unchecked"],
    ].map(([field, posting_value, jd_value, result]) => ({
      field,
      posting_value,
      jd_value,
      result,
    })),
    jd_truncated: true,
    created_at: "2026-12-25T09:00:00Z",
  };
}

async function mockModeration(page: Page) {
  let status = "pending";
  let rejectReason: string | null = null;
  let rejectRuleIds: string[] = [];
  let aiReview: ReturnType<typeof reviewResult> | null = null;
  const rejectBodies: unknown[] = [];
  const reviewLanguages: (string | null)[] = [];
  const posting = () => ({
    id: postingId,
    title: "Go Backend Engineer",
    status,
    reject_reason: rejectReason,
    reject_rule_ids: rejectRuleIds,
    last_reject_rule_ids: rejectRuleIds,
    policy_accepted_version: "1.0",
    policy_accepted_at: "2026-12-25T08:00:00Z",
    ai_review: aiReview,
    recruiter,
    location: "Ho Chi Minh City",
    employment_type: "Full-time",
    salary_min: 1500,
    salary_max: 2500,
    salary_currency: "USD",
    interview_slot: 10,
    interview_duration: 30,
    required_avatar: null,
    required_voice: null,
    created_at: "2026-10-12T08:00:00Z",
    content_path: "https://files.example.com/jd/go-backend.pdf",
    document_url: null,
    document_expires_at: null,
    raw_text: null,
    refinement_note: "",
    review_submitted: true,
    core_question_count: 50,
  });
  await page.route("https://files.example.com/**", (route) =>
    route.fulfill({
      headers: { "content-type": "application/pdf" },
      body: "%PDF-1.4\n%%EOF\n",
    }),
  );
  await page.route("http://localhost:8080/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const headers = {
      "access-control-allow-origin": "http://127.0.0.1:3100",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "Content-Type",
    };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/auth/me")
      return route.fulfill({ headers, json: { success: true, data: admin } });
    if (url.pathname === "/admin/job-postings") {
      const wanted = url.searchParams.get("status") ?? "pending";
      const items =
        wanted === "all" || wanted === status
          ? [
              {
                id: postingId,
                title: "Go Backend Engineer",
                status,
                recruiter,
                created_at: "2026-10-12T08:00:00Z",
              },
            ]
          : [];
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
    if (url.pathname === `/admin/job-postings/${postingId}`)
      return route.fulfill({
        headers,
        json: { success: true, data: posting() },
      });
    if (
      url.pathname === `/admin/job-postings/${postingId}/reject` &&
      method === "POST"
    ) {
      const body = route.request().postDataJSON() as {
        reject_reason: string;
        rule_ids: string[];
      };
      rejectBodies.push(body);
      status = "rejected";
      rejectReason = body.reject_reason;
      rejectRuleIds = body.rule_ids;
      return route.fulfill({
        headers,
        json: { success: true, data: posting() },
      });
    }
    if (
      url.pathname === `/admin/job-postings/${postingId}/ai-review` &&
      method === "POST"
    ) {
      const language = url.searchParams.get("language");
      reviewLanguages.push(language);
      aiReview = reviewResult(language ?? "en");
      return route.fulfill({
        headers,
        json: { success: true, data: aiReview },
      });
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
  return { rejectBodies, reviewLanguages };
}

test("admin reviews a pending posting and rejects it with a rule and a reason", async ({
  page,
}) => {
  const api = await mockModeration(page);
  await page.goto("/admin/job-postings");

  await expect(
    page.getByRole("heading", { level: 1, name: "Job Posting Moderation" }),
  ).toBeVisible();
  const row = page.getByRole("row", { name: /Go Backend Engineer/ });
  await expect(row).toContainText("Pending review");

  await row.getByRole("link", { name: "Review Go Backend Engineer" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/job-postings/${postingId}`));
  await expect(page.getByTitle("Job description PDF")).toHaveAttribute(
    "src",
    "https://files.example.com/jd/go-backend.pdf#navpanes=0",
  );
  await expect(
    page.getByRole("region", { name: "Decision" }).getByText("50"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog", { name: "Reject this posting?" });
  await dialog.getByRole("button", { name: "Reject posting" }).click();
  await expect(dialog.getByRole("alert")).toContainText([
    "Choose at least one rule",
    "Tell the recruiter why",
  ]);

  await dialog.getByRole("checkbox", { name: /^JP-08/ }).check();
  await dialog
    .getByLabel(/Reason for the recruiter/)
    .fill("Salary range is missing.");
  await dialog.getByRole("button", { name: "Reject posting" }).click();
  await expect(dialog).toBeHidden();
  const decision = page.getByRole("region", { name: "Decision" });
  await expect(page.getByText("“Salary range is missing.”")).toBeVisible();
  await expect(
    decision.getByRole("list", { name: "Rules cited" }).getByText("JP-08"),
  ).toBeVisible();
  expect(api.rejectBodies).toEqual([
    { reject_reason: "Salary range is missing.", rule_ids: ["JP-08"] },
  ]);

  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(
    page.getByText("No postings are waiting for review."),
  ).toBeVisible();
});

test("the AI review fits a phone in Vietnamese and fills in the rejection", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "NEXT_LOCALE", value: "vi", url: "http://127.0.0.1:3100" },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await mockModeration(page);
  await page.goto(`/admin/job-postings/${postingId}`);

  await page.getByRole("button", { name: "Chạy đánh giá AI" }).click();
  const problems = page.getByRole("list", { name: "Quy tắc cần xem" });
  await expect(problems.getByRole("listitem")).toHaveCount(3);
  await expect(problems.getByRole("listitem").first()).toContainText("JP-08");
  await expect(page.getByText(/JD dài hơn phần AI đã đọc/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "11 quy tắc đạt" }),
  ).toBeVisible();
  await expect(
    page.getByRole("row", { name: /^Mức lương/ }).getByText("Không khớp"),
  ).toBeVisible();
  expect(api.reviewLanguages).toEqual(["vi"]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  // The stored review is there after a reload, without a second run.
  await page.reload();
  await expect(page.getByRole("button", { name: "Chạy lại" })).toBeVisible();
  await expect(problems.getByRole("listitem")).toHaveCount(3);
  expect(api.reviewLanguages).toHaveLength(1);

  await page.getByRole("button", { name: "Từ chối" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: /^JP-08/ })).toBeChecked();
  await expect(dialog.getByLabel(/Lý do gửi nhà tuyển dụng/)).toHaveValue(
    "JP-08: State the salary range in the JD.",
  );
  await expect(
    dialog.getByRole("button", { name: "Từ chối tin" }),
  ).toBeInViewport();
});

test("queue filters live in the URL", async ({ page }) => {
  await mockModeration(page);
  await page.goto("/admin/job-postings");
  const status = page.getByRole("combobox", { name: "Filter by status" });
  await status.click();
  await page.getByRole("option", { name: "All" }).click();
  await expect(page).toHaveURL(/status=all/);
  await expect(status).toHaveText("All");
  await page.reload();
  await expect(
    page.getByRole("combobox", { name: "Filter by status" }),
  ).toHaveText("All");
});
