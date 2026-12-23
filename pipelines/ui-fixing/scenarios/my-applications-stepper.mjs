import { candidate, id, paged } from "./_batch-1216.mjs";
const soon = new Date(Date.now() + 4.85 * 3600e3).toISOString();
const app = (n, title, company, loc, status, extra = {}) => ({
  id: id(n, "c"), job_posting_id: id(n, "d"), job_posting_title: title, company_name: company, job_posting_location: loc,
  status, reject_reason: null, interview_deadline: null, can_start_interview: false, blocker: null, interview: null,
  created_at: "2026-12-17T08:00:00Z", updated_at: "2026-12-17T08:00:00Z", ...extra,
});
const items = [
  app(1, "QA Automation Engineer at Lantern Digital", "Lantern Digital", "Remote", "interview_eligible", { interview_deadline: soon, can_start_interview: true }),
  app(2, "Backend Engineer at Lotus Systems", "Lotus Systems", "Hồ Chí Minh", "interview_eligible", { interview_deadline: soon, can_start_interview: true }),
  app(3, "Frontend Engineer at Mekong Labs", "Mekong Labs", "Hà Nội", "rejected", { reject_reason: "The 24-hour interview window expired.", interview_deadline: "2026-12-18T08:00:00Z" }),
  app(4, "Platform Engineer at Mekong Labs", "Mekong Labs", "Đà Nẵng", "interviewed", { interview: { id: id(4, "e"), completed_at: "2026-12-18T07:00:00Z", status: "completed", end_reason: "completed" } }),
];
export default {
  name: "my-applications-stepper", path: "/applications", viewport: { width: 1280, height: 760 }, user: candidate,
  api(u) { if (u.pathname === "/applications") return paged(items); },
  selector: "main",
};
