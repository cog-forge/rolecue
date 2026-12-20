// Job postings list: missing Withdrawn option in the Status dropdown, and small Create job posting button.
const row = (n, title, status, created, extra = {}) => ({
  id: `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`,
  title,
  status,
  reject_reason: null,
  location: "Ho Chi Minh City",
  employment_type: "Full-time",
  interview_slot: status === "open" ? 5 : null,
  core_question_count: 8,
  target_question_count: 8,
  review_submitted: true,
  review_withdrawn_at: null,
  created_at: created,
  updated_at: created,
  ...extra,
});
const items = [
  row(1, "Senior Go Engineer", "pending", "2026-12-18T08:00:00Z", {
    review_submitted: false,
    review_withdrawn_at: "2026-12-19T10:30:00Z",
  }),
  row(2, "Frontend Engineer", "pending", "2026-12-17T08:00:00Z", {
    review_submitted: false,
  }),
  row(3, "Platform Engineer", "open", "2026-12-15T08:00:00Z"),
  row(4, "QA Automation Engineer", "rejected", "2026-12-14T08:00:00Z"),
];
export default {
  name: "postings-withdrawn-filter",
  path: "/recruiter/job-postings",
  viewport: { width: 1280, height: 760 },
  api(u) {
    if (u.pathname === "/job-postings/quota") return { active: 4, limit: 20 };
    if (u.pathname === "/job-postings")
      return { items, pagination: { limit: 20, offset: 0, total: items.length } };
  },
  async prepare(page) {
    await page.locator("#posting-status").click();
    await page.locator('[role="listbox"]').waitFor({ state: "visible", timeout: 5000 });
  },
};
