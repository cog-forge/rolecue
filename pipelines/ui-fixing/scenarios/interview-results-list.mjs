// Interview Results list: a column of ">" chevrons on the right edge of every row, and tight row padding.
const postingId = "33333333-3333-4333-8333-333333333333";
const row = (i, name, title) => ({
  id: `44444444-4444-4444-8444-${String(i).padStart(12, "0")}`, job_posting_id: postingId, job_posting_title: title, status: "interviewed",
  submitted_at: "2026-12-10T08:00:00Z", candidate: { id: `55555555-5555-4555-8555-${String(i).padStart(12, "0")}`, name, email: `c${i}@example.com`, image: null },
  interview_eligible: false, interview_deadline: null, reject_reason: null, updated_at: "2026-12-11T08:00:00Z",
});
const items = [
  row(1, "Trần Minh Khang", "Backend Engineer at Lotus Systems · Open applications"),
  row(2, "Đặng Hoài Nam", "Backend Engineer at Lotus Systems · Waiting for interview"),
  row(3, "Đặng Hoài Nam", "QA Automation Engineer at Lotus Systems · Final decision"),
  row(4, "Nguyễn Quốc Bảo", "Platform Engineer at Lotus Systems · Capacity full"),
];
export default {
  name: "interview-results-list",
  path: "/recruiter/interview-results",
  viewport: { width: 1280, height: 800 },
  api(u) {
    if (u.pathname === "/recruiter/applications") return { items, pagination: { limit: 20, offset: 0, total: items.length } };
    if (u.pathname.startsWith("/job-postings") && u.searchParams.has("limit")) return { items: [], pagination: { limit: 1, offset: 0, total: 0 } };
  },
  selector: "ul[aria-label^='Applications'], ul[aria-label^='Interview']",
};
