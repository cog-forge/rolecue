import { expect, test, type Page } from "@playwright/test";

// No page.route here: every request reaches the real API and auth service, seeded by
// api/migrations/seed-demo.mjs.
const password =
  process.env.ROLECUE_DEMO_PASSWORD ?? "smoke-e2e-only-password";
const postingTitle = "QA Automation Engineer at Lotus Systems · Funding needed";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  // A submit before hydration would be a plain form post that never reaches the auth client.
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

function lastPathSegment(page: Page) {
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

test("Recruiter funds slots, Candidate applies, Recruiter approves the CV", async ({
  browser,
}) => {
  const recruiter = await (await browser.newContext()).newPage();
  const candidate = await (await browser.newContext()).newPage();

  await signIn(recruiter, "bao.recruiter@gmail.com");
  await recruiter.goto("/recruiter/job-postings");
  await recruiter.getByLabel("Search by title").fill("Funding needed");
  await recruiter.getByLabel("Search by title").press("Enter");
  await recruiter
    .getByRole("link", { name: postingTitle, exact: true })
    .click();
  await expect(recruiter).toHaveURL(/\/recruiter\/job-postings\/[0-9a-f-]{36}/);
  const postingId = lastPathSegment(recruiter);

  const capacity = recruiter.locator("#interview-capacity");
  await capacity.getByLabel("Interview slots to fund").fill("2");
  await capacity
    .getByRole("button", { name: "Fund interview slots" })
    .click();
  await recruiter
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm & fund" })
    .click();
  await expect(capacity.getByText("0 / 2")).toBeVisible();

  await signIn(candidate, "trong.candidate@gmail.com");
  await candidate.goto(`/jobs/${postingId}`);
  await candidate
    .getByRole("button", { name: "Apply with your CV" })
    .click();
  const dialog = candidate.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "smoke-cv.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% smoke test CV\n%%EOF\n"),
  });
  await dialog.getByRole("button", { name: "Send application" }).click();
  await dialog.getByRole("link", { name: "View my application" }).click();
  await expect(candidate).toHaveURL(/\/applications\/[0-9a-f-]{36}/);
  const applicationId = lastPathSegment(candidate);
  await expect(candidate.getByText("Awaiting CV review").first()).toBeVisible();

  await recruiter.goto(
    `/recruiter/job-postings/${postingId}/applications/${applicationId}`,
  );
  const approve = recruiter.getByRole("button", { name: "Approve CV" });
  await approve.click();
  await expect(approve).toHaveCount(0);

  await candidate.reload();
  await expect(candidate.getByText("Interview eligible").first()).toBeVisible();
  await expect(candidate.getByText("Interview deadline").first()).toBeVisible();
});
