import { id } from "./_batch-1216.mjs";
const row = (n, title, status, submitted) => ({
  id: id(n, "d"), title, status, reject_reason: null, location: "Hà Nội", employment_type: "full_time", interview_slot: null,
  core_question_count: 8, target_question_count: 20, review_submitted: submitted, review_withdrawn_at: null,
  created_at: "2026-12-01T08:00:00Z", updated_at: "2026-12-10T08:00:00Z",
});
const items = [row(1, "Backend Engineer", "pending", true), row(2, "Platform Engineer", "open", true), row(3, "QA Engineer", "closed", true)];
export default {
  name: "postings-skeleton",
  path: "/recruiter/job-postings",
  viewport: { width: 1280, height: 640 },
  async api(u) {
    if (u.pathname !== "/job-postings") return;
    // The second request is slow, as on the deployed site.
    if (u.searchParams.get("status")) await new Promise((resolve) => setTimeout(resolve, 20000));
    return { items, pagination: { limit: 20, offset: 0, total: items.length } };
  },
  async prepare(page) {
    await page.locator("#posting-status").click();
    await page.getByRole("option", { name: "Closed", exact: true }).first().click();
    await page.waitForTimeout(700);
  },
  settle: 300,
};
