import { expect, test, type Page, type Route } from "@playwright/test";

// A refused save shows each field's own message under that field, in the active language, and never
// only the generic "Some of the information isn't valid" line (Discord #ui-fixing).

const generic = "Some of the information isn't valid. Check it and try again.";
const headers = {
  "access-control-allow-origin": "http://127.0.0.1:3100",
  "access-control-allow-credentials": "true",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "Content-Type",
};
const ok = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, headers, json: { success: true, data } });

// The shared shape: every refused field in details.fields.
function refused(route: Route, code: string, fields: object[]) {
  return route.fulfill({
    status: 400,
    headers,
    json: {
      success: false,
      error: {
        code,
        message: "backend English that must not be shown",
        details: { fields },
      },
    },
  });
}

const user = (role: "recruiter" | "candidate") => ({
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Alex Doe",
  email: "alex@example.com",
  image: null,
  role,
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: true,
  onboarding_completed: true,
});

const postingId = "33333333-3333-4333-8333-333333333333";
const bankPath = `/job-postings/${postingId}/questions`;

async function mockQuestionBank(page: Page) {
  const posts: unknown[] = [];
  const posting = {
    id: postingId,
    title: "Backend Engineer",
    status: "pending",
    reject_reason: null,
    raw_text: "Technical backend role",
    has_document: true,
    seniority_level: "senior",
    requirements: [],
    refinement_note: "",
    review_submitted: false,
    location: null,
    employment_type: null,
    salary_min: null,
    salary_max: null,
    salary_currency: "USD",
    interview_duration: null,
    interview_slot: null,
    required_avatar: null,
    required_voice: null,
    core_question_count: 1,
    created_at: "2026-10-12T08:00:00Z",
  };
  await page.route("http://localhost:8080/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname === "/auth/me") return ok(route, user("recruiter"));
    if (pathname === bankPath && method === "GET")
      return ok(route, {
        questions: [
          {
            id: "44444444-4444-4444-8444-444444444401",
            content: "Explain Go channels.",
            rubric_id: null,
            expected_answer: "Key points.",
            grading_incomplete: false,
            grading_issues: [],
            revision: "a".repeat(64),
          },
        ],
        grading_ready: true,
        grading_incomplete_count: 0,
        posting_status: "pending",
        editable: true,
        max_question_length: 1000,
        generation_size: 2,
        review_submitted: false,
      });
    if (pathname === `/job-postings/${postingId}` && method === "GET")
      return ok(route, posting);
    if (pathname === bankPath && method === "POST") {
      posts.push(route.request().postDataJSON());
      // The API counts characters its own way: it refuses text the browser let through.
      return refused(route, "VALIDATION_ERROR", [
        { field: "content", reason: "too_long", params: { max: 1000 } },
      ]);
    }
    return route.fulfill({
      status: 404,
      headers,
      json: { success: false, error: { code: "NOT_FOUND", message: "x" } },
    });
  });
  return posts;
}

test("a question the API finds too long shows the limit under the text box", async ({
  page,
}) => {
  const posts = await mockQuestionBank(page);
  await page.goto(`/recruiter/job-postings/${postingId}/questions`);
  await page
    .getByRole("button", { name: "Add a question", exact: true })
    .click();
  const form = page.getByRole("form", { name: "Add a question" });
  const box = form.getByLabel("Add a question");
  await box.fill("What is a goroutine leak?");
  await form.getByRole("button", { name: "Add question" }).click();

  const message = form.getByText("Use at most 1,000 characters.", {
    exact: true,
  });
  await expect(message).toBeVisible();
  await expect(box).toHaveAttribute("aria-invalid", "true");
  const describedBy = (await box.getAttribute("aria-describedby")) ?? "";
  expect(describedBy.split(" ")).toContain(await message.getAttribute("id"));
  await expect(page.getByText(generic)).toHaveCount(0);
  await expect(page.getByText("backend English", { exact: false })).toHaveCount(
    0,
  );
  expect(posts).toHaveLength(1);
});

const profileId = "22222222-2222-4222-8222-222222222222";

async function mockRoleProfile(page: Page) {
  const puts: unknown[] = [];
  const profile = {
    id: profileId,
    title: "Backend Engineer",
    hasOriginalDocument: false,
    rawText: "Senior Backend Engineer. Go and PostgreSQL. ".repeat(4),
    seniorityLevel: "senior",
    requirements: [
      {
        name: "Go",
        target: "Build concurrent services",
        kind: "skill",
        category: "programming_language",
        type: "required",
        evidenceText: null,
      },
      {
        name: "Teamwork",
        target: "Works well with others",
        kind: "technology",
        category: null,
        type: "required",
        evidenceText: null,
      },
    ],
    refinementNote: "",
    status: "review",
    createdAt: "2026-10-10T00:00:00Z",
  };
  await page.route("http://localhost:8080/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname === "/auth/me") return ok(route, user("candidate"));
    if (pathname === `/role-profiles/${profileId}` && method === "GET")
      return ok(route, profile);
    if (pathname === `/role-profiles/${profileId}` && method === "PUT") {
      puts.push(route.request().postDataJSON());
      return refused(route, "VALIDATION_ERROR", [
        { field: "requirements.name", index: 1, reason: "soft_skill" },
      ]);
    }
    return route.fulfill({
      status: 404,
      headers,
      json: { success: false, error: { code: "NOT_FOUND", message: "x" } },
    });
  });
  return puts;
}

for (const { locale, message } of [
  {
    locale: "en",
    message:
      "Keep technical requirements only; remove behavioral or soft skills.",
  },
  {
    locale: "vi",
    message: "Chỉ giữ yêu cầu kỹ thuật; hãy bỏ kỹ năng mềm hoặc hành vi.",
  },
]) {
  test(`a refused requirement row is marked by its index (${locale})`, async ({
    page,
    context,
  }) => {
    await context.addCookies([
      { name: "NEXT_LOCALE", value: locale, url: "http://127.0.0.1:3100" },
    ]);
    const puts = await mockRoleProfile(page);
    await page.goto(`/role-profiles/${profileId}`);
    await page
      .getByRole("button", {
        name: locale === "en" ? "Save review" : "Lưu bản xem lại",
      })
      .click();

    // Under the second requirement (index 1), not the first, and no generic banner instead.
    await expect(page.locator("#requirement-1-error")).toHaveText(message);
    await expect(page.locator("#requirement-1-name")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(page.locator("#requirement-0-name")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    await expect(page.locator("#requirement-0-error")).toHaveCount(0);
    expect(puts).toHaveLength(1);
    await expect(page.getByText(generic)).toHaveCount(0);
  });
}
