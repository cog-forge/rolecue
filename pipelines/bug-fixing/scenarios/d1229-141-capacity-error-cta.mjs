// Recruiter tries to fund interview capacity and the API returns HTTP 500.
// The error alert should not display a "Buy coins" button for non-balance failures.
import { postingBankApi, postingId, posting } from "./_posting-bank.mjs";
import { listed } from "./_batch-1216.mjs";

export default {
  name: "d1229-141-capacity-error-cta",
  path: `/recruiter/job-postings/${postingId}`,
  viewport: { width: 1200, height: 900 },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}`)
      return {
        ...posting,
        id: postingId,
        title: "Senior Backend Engineer",
        status: "open",
        interview_slot: null,
      };
    if (
      u.pathname === `/job-postings/${postingId}/interview-capacity` &&
      m === "GET"
    )
      return {
        interview_slot: null,
        funded: false,
        price_per_slot: 20,
        cv_approvals: 0,
        consumed: 0,
        available_to_approve: 0,
        refundable: 0,
        posting_status: "open",
        refunded: null,
      };
    if (
      u.pathname === `/job-postings/${postingId}/interview-capacity` &&
      m === "POST"
    )
      return {
        __status: 500,
        body: {
          success: false,
          error: {
            code: "INTERNAL_ERROR",
            message: "Service temporarily unavailable",
          },
        },
      };
    if (u.pathname === "/wallet")
      return {
        balance: 500,
        currency: "COIN",
        updated_at: "2026-12-20T08:00:00Z",
      };
    if (u.pathname === "/voices") return listed([]);
    if (u.pathname === "/inventory/avatars") return listed([]);
    if (u.pathname.endsWith("/applications"))
      return { items: [], pagination: { limit: 20, offset: 0, total: 0 } };
    return postingBankApi(u, m, b);
  },
  async prepare(page) {
    const input = page
      .locator("#interview-capacity input[type='number']")
      .first();
    await input.waitFor({ timeout: 15000 });
    await input.fill("5");
    await page
      .locator("#interview-capacity button[type='submit']")
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ timeout: 5000 });
    await dialog
      .getByRole("button", { name: /fund|confirm|buy|pay/i })
      .last()
      .click();
    await page
      .locator("#interview-capacity [role='alert']")
      .first()
      .waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
  },
  selector: "#interview-capacity",
};
