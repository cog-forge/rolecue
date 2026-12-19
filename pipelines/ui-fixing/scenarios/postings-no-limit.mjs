// Postings list: no way to sort (a year-old posting meant paging to the end) and no sign of the posting limit.
const row = (n, title, status, created) => ({
  id: `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`, title, status, reject_reason: null, location: "Hà Nội",
  employment_type: "full_time", interview_slot: status === "open" ? 5 : null, core_question_count: 50, review_submitted: true,
  created_at: created, updated_at: created,
});
const items = [
  row(1, "QA Automation Engineer at Mekong Labs", "rejected", "2026-12-07T08:00:00Z"),
  row(2, "Platform Engineer at Mekong Labs", "closed", "2026-12-06T08:00:00Z"),
  row(3, "Frontend Engineer at Mekong Labs", "open", "2026-12-06T08:00:00Z"),
  row(4, "Backend Engineer at Mekong Labs", "open", "2025-12-03T08:00:00Z"),
];
export default {
  name: "postings-no-limit",
  path: "/recruiter/job-postings",
  viewport: { width: 1280, height: 760 },
  api(u) {
    if (u.pathname === "/job-postings/quota") return { active: 20, limit: 20 };
    if (u.pathname === "/job-postings") return { items, pagination: { limit: 20, offset: 0, total: items.length } };
  },
  selector: "main",
};
