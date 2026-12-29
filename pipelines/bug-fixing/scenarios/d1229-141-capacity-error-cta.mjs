// Recruiter tries to fund interview capacity and the API returns HTTP 500.
// The error alert should not display a "Buy coins" button for non-balance failures.
const postingId = "44444444-4444-4444-8444-444444444444";

export default {
  name: "d1229-141-capacity-error-cta",
  path: `/recruiter/postings/${postingId}`,
  viewport: { width: 1200, height: 900 },
  api(u, m) {
    if (u.pathname === `/job-postings/${postingId}`)
      return {
        id: postingId,
        title: "Senior Backend Engineer",
        status: "open",
        review_submitted: true,
        interview_slot: null,
        created_at: "2026-12-20T08:00:00Z",
        updated_at: "2026-12-20T08:00:00Z",
      };
    if (u.pathname === `/job-postings/${postingId}/capacity` && m === "GET")
      return {
        job_posting_id: postingId,
        posting_status: "open",
        funded: false,
        interview_slot: null,
        price_per_slot: 20,
        cv_approvals: 0,
        available_to_approve: 0,
        consumed: 0,
      };
    if (u.pathname === `/job-postings/${postingId}/capacity` && m === "POST")
      return {
        __status: 500,
        body: {
          success: false,
          error: { code: "INTERNAL_ERROR", message: "Service temporarily unavailable" },
        },
      };
    if (u.pathname === "/wallet")
      return { balance: 500, currency: "COIN", updated_at: "2026-12-20T08:00:00Z" };
    if (u.pathname.endsWith("/applications"))
      return { items: [], pagination: { limit: 20, offset: 0, total: 0 } };
  },
  async prepare(page) {
    const input = page.locator("#interview-capacity input[type='number']").first();
    await input.fill("5");
    await page.locator("#interview-capacity button[type='submit']").first().click();
    const confirmBtn = page.locator("[role='alertdialog'] button, [role='dialog'] button").last();
    if (await confirmBtn.isVisible().catch(() => false)) {
      await confirmBtn.click();
    }
    await page.waitForTimeout(800);
  },
  selector: "#interview-capacity",
};
