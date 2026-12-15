// Received Applications: rows with the repeated deadline text and chevrons, tight padding.
const postingId = "33333333-3333-4333-8333-333333333333";
const app = (i, name, email, over = {}) => ({
  id: `44444444-4444-4444-8444-${String(i).padStart(12, "0")}`,
  job_posting_id: postingId,
  job_posting_title: "Backend Engineer at Lotus Systems · Open applications",
  status: "pending",
  submitted_at: `2026-12-10T08:00:00Z`,
  candidate: { id: `55555555-5555-4555-8555-${String(i).padStart(12, "0")}`, name, email, image: null },
  interview_eligible: false,
  interview_deadline: null,
  reject_reason: null,
  updated_at: "2026-12-11T08:00:00Z",
  ...over,
});
const items = [
  app(1, "Đặng Hoài Nam", "nam.candidate@gmail.com", { status: "interview_eligible", interview_eligible: true, interview_deadline: "2099-12-14T02:28:00Z" }),
  app(2, "Nguyễn Quốc Bảo", "bao.candidate@gmail.com", { status: "interview_eligible", interview_eligible: true, interview_deadline: "2099-12-14T02:28:00Z" }),
  app(3, "Trần Minh Khang", "khang@example.com", { status: "interviewed" }),
  app(4, "Lê Thu Hà", "ha@example.com"),
];
export default {
  name: "applications-list",
  path: "/recruiter/applications",
  viewport: { width: 1280, height: 800 },
  api(url) {
    if (url.pathname === "/recruiter/applications")
      return { items, pagination: { limit: 20, offset: 0, total: items.length } };
    if (url.pathname.startsWith("/job-postings") && url.searchParams.has("limit"))
      return { items: [], pagination: { limit: 1, offset: 0, total: 0 } };
  },
  selector: "ul[aria-label^='Applications']",
};
