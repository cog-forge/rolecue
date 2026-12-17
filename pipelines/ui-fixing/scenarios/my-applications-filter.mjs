import { candidate, id, paged } from "./_batch-1216.mjs";
const app = (n, title, company, status, day, reason = null) => ({
  id: id(n, "c"), job_posting_id: id(n, "d"), job_posting_title: title, company_name: company, job_posting_location: "Hà Nội",
  status, reject_reason: reason, interview_deadline: null, can_start_interview: false, blocker: null, interview: null,
  created_at: `2026-11-${day}T08:00:00Z`, updated_at: `2026-12-${day}T08:00:00Z`,
});
const items = [
  app(1, "Backend Engineer", "Lantern Digital", "rejected", "30", "The 24-hour interview window expired."),
  app(2, "Platform Engineer", "Mekong Labs", "interviewed", "28"),
  app(3, "QA Automation Engineer", "Lotus Systems", "pending", "26"),
  app(4, "Frontend Engineer", "Saigon Product Studio", "approved", "24"),
];
export default {
  name: "my-applications-filter",
  path: "/applications?status=rejected&status=approved&sort=updated_desc",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(u) {
    if (u.pathname !== "/applications") return;
    const wanted = u.searchParams.getAll("status");
    return paged(wanted.length ? items.filter((a) => wanted.includes(a.status)) : items);
  },
  async prepare(page) {
    const filter = page.getByRole("button", { name: /^Filter/ });
    if (await filter.count()) {
      await filter.click();
      await page.waitForTimeout(400);
    }
  },
};
