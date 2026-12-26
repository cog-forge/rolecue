import { expect, test, type Page } from "@playwright/test";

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
const headers = {
  "access-control-allow-origin": "http://127.0.0.1:3100",
  "access-control-allow-credentials": "true",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "Content-Type",
};

const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "44444444-4444-4444-8444-444444444444";
const interviewId = "55555555-5555-4555-8555-555555555555";
const candidateId = "77777777-7777-4777-8777-777777777777";
const detailPath = `/job-postings/${postingId}/applications/${applicationId}`;
const resultsPath = "/recruiter/interview-results";
const resultPath = `${resultsPath}/${postingId}/${applicationId}`;
const recruiterDetailPath = `/recruiter/job-postings/${postingId}/applications/${applicationId}`;

type Status = "interviewed" | "interview_eligible" | "approved" | "rejected";

type Scenario = {
  status?: Status;
  resultCount?: number;
  // The Application's interview deadline state. A missed deadline is interview_eligible with
  // interview_eligible false.
  missed?: boolean;
  canDecide?: boolean;
  // opens_at as the server computes it; null when no deadline exists for the posting.
  opensAt?: string | null;
  // Makes the decision request fail with this envelope instead of applying the decision.
  decisionError?: { status: number; code: string; message: string };
  // When set, the decision response waits for this promise before it is sent.
  decisionGate?: Promise<void>;
};

function detail(
  status: Status,
  canDecide: boolean,
  opensAt: string | null,
  missed: boolean,
) {
  return {
    id: applicationId,
    job_posting_id: postingId,
    job_posting_title: "Backend Engineer",
    status,
    submitted_at: "2026-10-10T08:00:00Z",
    candidate: {
      id: candidateId,
      name: "Riley Candidate",
      email: "riley@example.com",
      image: null,
    },
    interview_eligible: status === "interview_eligible" && !missed,
    interview_deadline:
      status === "interview_eligible" || status === "interviewed"
        ? "2020-01-01T08:00:00Z"
        : null,
    reject_reason:
      status === "rejected" && missed ? "Interview deadline passed" : null,
    updated_at: "2026-10-24T09:00:00Z",
    job_posting: {
      id: postingId,
      title: "Backend Engineer",
      status: "open",
      interview_slot: 5,
      cv_approvals: 1,
    },
    cv: {
      url: "https://files.example.com/cv/riley.pdf?signature=test",
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    },
    interview: {
      id: interviewId,
      started_at: "2026-10-12T08:00:00Z",
      completed_at: "2026-10-12T08:40:00Z",
      status: "completed",
      score: 78,
      record_status: "ready",
    },
    final_review: { opens_at: opensAt, can_decide: canDecide },
  };
}

// Serves one Application the way Go does: the detail carries the interview summary and the final
// review gate, the evidence endpoints answer only when asked, and a decision changes the state
// the next read returns. Every evidence and decision request is counted.
async function mockDecision(page: Page, scenario: Scenario = {}) {
  let status: Status = scenario.status ?? "interviewed";
  const decisions: unknown[] = [];
  const evidence = { report: 0, recording: 0, transcript: 0 };
  const canDecide = scenario.canDecide ?? false;
  const opensAt =
    scenario.opensAt === undefined ? "2099-06-15T12:00:00Z" : scenario.opensAt;
  const missed = scenario.missed ?? false;
  const additional = Array.from(
    { length: (scenario.resultCount ?? 1) - 1 },
    (_, index) => ({
      ...detail("interviewed", canDecide, opensAt, false),
      id: `44444444-4444-4444-8444-${String(index + 1).padStart(12, "0")}`,
      candidate: {
        ...detail("interviewed", canDecide, opensAt, false).candidate,
        name: `Candidate ${index + 2}`,
      },
    }),
  );

  await page.route("http://localhost:8080/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) =>
      route.fulfill({ headers, json: { success: true, data } });

    if (url.pathname === "/auth/me") return ok(recruiter);
    if (url.pathname === "/recruiter/applications") {
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      const filter = url.searchParams.get("status");
      const items = [
        detail(status, canDecide, opensAt, missed),
        ...additional,
      ].filter((item) => !filter || item.status === filter);
      return ok({
        items: items.slice(offset, offset + limit),
        pagination: { total: items.length, offset, limit },
      });
    }
    const selected = additional.find(
      (item) =>
        url.pathname === `/job-postings/${postingId}/applications/${item.id}`,
    );
    if (selected) return ok(selected);
    if (url.pathname.endsWith("/ai-advice") && method === "GET")
      return ok({ available: true, advice: null });
    if (url.pathname === detailPath && method === "GET")
      return ok(detail(status, canDecide, opensAt, missed));
    if (url.pathname === `${detailPath}/decision` && method === "POST") {
      decisions.push(request.postDataJSON());
      if (scenario.decisionGate) await scenario.decisionGate;
      if (scenario.decisionError)
        return route.fulfill({
          status: scenario.decisionError.status,
          headers,
          json: {
            success: false,
            error: {
              code: scenario.decisionError.code,
              message: scenario.decisionError.message,
            },
          },
        });
      const body = request.postDataJSON() as { decision: string };
      status = body.decision === "approve" ? "approved" : "rejected";
      return ok(detail(status, canDecide, opensAt, missed));
    }
    if (url.pathname === `/interviews/${interviewId}/report`) {
      evidence.report += 1;
      return ok({
        interview_id: interviewId,
        type: "recruitment",
        status: "completed",
        overall_score: 78,
        started_at: "2026-10-12T08:00:00Z",
        completed_at: "2026-10-12T08:40:00Z",
        summary: "Solid system design answers with clear tradeoffs.",
        scoring: {
          method: "rubric",
          outcome: "complete",
          withheld_reason: null,
          assigned_questions: 1,
          graded_questions: 1,
          weight_total: 100,
          decimals: 2,
        },
        breakdown: [
          {
            metric_id: "dddddddd-dddd-4ddd-8ddd-000000000001",
            name: "Communication",
            score: 78,
            weight: 100,
            question_count: 1,
          },
        ],
        questions: [
          {
            position: 1,
            question_number: 1,
            kind: "core",
            question: "Walk me through a service you built.",
            answer: "I built the payments API in Go.",
            feedback: null,
          },
        ],
        graded_questions: [
          {
            question_number: 1,
            status: "graded",
            rubric_name: "Recruiter rubric: service design",
            total: 78,
            earned: 7,
            max: 9,
            metrics: [
              {
                metric_id: "dddddddd-dddd-4ddd-8ddd-000000000001",
                name: "Communication",
                earned: 7,
                max: 9,
                score: 77.78,
              },
            ],
            criteria: [
              {
                criterion_id: "eeeeeeee-eeee-4eee-8eee-000000000001",
                name: "Explains the service boundaries",
                metric_id: "dddddddd-dddd-4ddd-8ddd-000000000001",
                metric_name: "Communication",
                points: 7,
                max_points: 9,
                evidence: "the payments API in Go",
                evidence_position: 1,
                feedback: "Clear scope, light on failure modes.",
              },
            ],
          },
        ],
      });
    }
    if (url.pathname === `${detailPath}/recording`) {
      evidence.recording += 1;
      return ok({
        record_status: "ready",
        url: "https://files.example.com/recordings/riley.webm?signature=test",
        expires_at: "2099-01-01T08:00:00Z",
      });
    }
    if (url.pathname === `${detailPath}/transcript`) {
      evidence.transcript += 1;
      return ok({
        turns: [
          {
            position: 1,
            question_number: 1,
            kind: "core",
            question: "Walk me through a service you built.",
            answer: "I built the payments API in Go.",
          },
        ],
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
  return { decisions, evidence };
}

test("the result shows the rubric, recording and transcript with expandable grading details", async ({
  page,
}) => {
  const { evidence } = await mockDecision(page);
  await page.route("https://files.example.com/recordings/**", (route) =>
    route.abort(),
  );
  await page.goto(recruiterDetailPath);
  const open = page.getByRole("link", {
    name: "View interview result",
    exact: true,
  });
  await expect(open).toHaveAttribute(
    "href",
    `${resultPath}?posting=${postingId}`,
  );
  expect(evidence).toEqual({ report: 0, recording: 0, transcript: 0 });
  await expect(
    page.getByRole("heading", { name: "Final decision", exact: true }),
  ).toHaveCount(0);
  await open.click();
  await expect(page).toHaveURL(`${resultPath}?posting=${postingId}`);

  await expect(
    page.getByRole("heading", { level: 1, name: "Riley Candidate" }),
  ).toBeVisible();
  const result = page.getByRole("heading", { name: "Interview", exact: true });
  await expect(result).toBeVisible();
  await expect(page.getByText("Evaluated", { exact: true })).toBeVisible();
  await expect(page.getByTestId("overall-score")).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Transcript" })
      .getByText("Walk me through a service you built.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("video[aria-label=Recording]")).toHaveAttribute(
    "src",
    /files\.example\.com\/recordings/,
  );
  await expect(
    page.getByText("We couldn't play the recording. Try again."),
  ).toBeVisible();
  expect(evidence).toEqual({ report: 1, recording: 1, transcript: 1 });

  await page
    .locator("details")
    .filter({ has: page.getByTestId("overall-formula") })
    .locator("summary")
    .click();
  await expect(
    page.getByText("Solid system design answers with clear tradeoffs."),
  ).toBeVisible();
  // How the overall was reached: overall, formula, weighted metric, then each criterion of the question.
  await expect(page.getByTestId("overall-score")).toHaveText("78.00 / 100");
  await expect(page.getByTestId("overall-formula")).toHaveText(
    "(78.00 × 100) ÷ 100 = 78.00",
  );
  await expect(
    page.getByTestId("metric-list").getByText("Communication", { exact: true }),
  ).toBeVisible();
  const grading = page.getByTestId("question-grading");
  await grading.locator("summary").click();
  await expect(
    grading.getByText("Explains the service boundaries"),
  ).toBeVisible();
  await expect(grading).toContainText("7 / 9 points");
  await expect(grading).toContainText(
    "Rubric: Recruiter rubric: service design",
  );
  expect(evidence.report).toBe(1);

  await expect(
    page.getByRole("button", { name: "Decide with AI" }),
  ).toBeEnabled();
});

test("Approve and Reject stay disabled and show when the final decision opens until the server says it can decide", async ({
  page,
}) => {
  await mockDecision(page, {
    canDecide: false,
    opensAt: "2099-01-01T08:00:00Z",
  });
  await page.goto(resultPath);

  await expect(
    page.getByRole("button", { name: "Approve application" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Reject application" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("heading", { name: "Final decision is not open yet" }),
  ).toBeVisible();
  await expect(page.getByText(/Decisions open .*2099/)).toBeVisible();
});

test("once the server allows a decision, Approve posts once and the status changes only after the server confirms", async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { decisions } = await mockDecision(page, {
    canDecide: true,
    decisionGate: gate,
  });
  await page.goto(resultPath);

  const approve = page.getByRole("button", { name: "Approve application" });
  await expect(approve).toBeEnabled();
  await approve.click();

  const dialog = page.getByRole("dialog", {
    name: "Approve this application?",
  });
  const sent = page.waitForRequest(
    (req) =>
      req.url().endsWith(`${detailPath}/decision`) && req.method() === "POST",
  );
  await dialog.getByRole("button", { name: "Confirm approval" }).click();
  await sent;

  await expect(
    dialog.getByRole("button", { name: "Approving…" }),
  ).toBeDisabled();
  await expect(page.getByText("Interviewed", { exact: true })).toBeVisible();
  await expect(page.getByText("Approved", { exact: true })).toHaveCount(0);

  release();

  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(decisions).toEqual([{ decision: "approve" }]);
});

test("a decision refused because the final review is locked shows the locked message and keeps the status", async ({
  page,
}) => {
  const { decisions } = await mockDecision(page, {
    canDecide: true,
    decisionError: {
      status: 409,
      code: "FINAL_REVIEW_LOCKED",
      message: "final review is locked",
    },
  });
  await page.goto(resultPath);

  await page.getByRole("button", { name: "Approve application" }).click();
  await page
    .getByRole("dialog", { name: "Approve this application?" })
    .getByRole("button", { name: "Confirm approval" })
    .click();

  await expect(
    page.getByRole("alert").filter({
      hasText: "Final decisions are not open yet.",
    }),
  ).toBeVisible();
  await expect(page.getByText("Interviewed", { exact: true })).toBeVisible();
  expect(decisions).toHaveLength(1);
});

test("an Application whose interview deadline was missed shows as rejected with no final decision", async ({
  page,
}) => {
  await mockDecision(page, { status: "interview_eligible", missed: true });
  await page.goto(recruiterDetailPath);

  await expect(page.getByText("Rejected", { exact: true })).toBeVisible();
  await expect(page.getByText("Interview deadline passed")).toBeVisible();
  await expect(
    page.getByText("Interview eligible", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Approve application" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Reject application" }),
  ).toHaveCount(0);
});

test("the sidebar opens interview results and candidates can be browsed across pages", async ({
  page,
}) => {
  const { evidence } = await mockDecision(page, { resultCount: 22 });
  const summaries = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return (
      url.pathname === "/recruiter/applications" &&
      url.searchParams.get("status") === "interviewed" &&
      url.searchParams.get("with_interview") === "true"
    );
  });
  await page.goto("/recruiter/applications");
  await page
    .getByRole("link", { name: "Interview Results", exact: true })
    .click();
  await expect(page).toHaveURL(resultsPath);
  await summaries;
  await expect(
    page.getByRole("heading", { name: "Interview Results" }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { name: /^Awaiting decision/, checked: true }),
  ).toBeVisible();
  expect(evidence).toEqual({ report: 0, recording: 0, transcript: 0 });
  await expect(
    page.getByRole("link", { name: /Candidate 21(?!\d)/ }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: /Candidate 20(?!\d)/ }).click();
  await expect(
    page.getByRole("heading", { name: "Candidate 20" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Next application" }).click();
  await expect(
    page.getByRole("heading", { name: "Candidate 21" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/page=2/);
  await page.getByRole("link", { name: "Previous application" }).click();
  await expect(
    page.getByRole("heading", { name: "Candidate 20" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to interview results" }).click();
  await expect(page).toHaveURL(resultsPath);
  expect(evidence).toEqual({ report: 1, recording: 0, transcript: 0 });
});
