import { candidate, id, paged } from "./_batch-1216.mjs";
const app = (n, title, company, status, reason = null, interview = null, deadline = null) => ({
  id: id(n, "c"), job_posting_id: id(n, "d"), job_posting_title: title, company_name: company, job_posting_location: "Hà Nội",
  status, reject_reason: reason, interview_deadline: deadline, can_start_interview: false, blocker: null, interview,
  created_at: "2026-12-10T08:00:00Z", updated_at: "2026-12-12T08:00:00Z",
});
const items = [
  app(1, "Frontend Engineer at Mekong Labs", "Mekong Labs", "rejected", "The 24-hour interview window expired.", null, "2026-12-11T08:00:00Z"),
  app(2, "Backend Engineer at Mekong Labs", "Mekong Labs", "interviewed"),
  app(3, "QA Automation Engineer at Lotus", "Lotus Systems", "pending"),
  app(4, "Platform Engineer at Saigon Studio", "Saigon Studio", "approved"),
];
export default {
  name: "candidate-applications-status",
  path: "/applications",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(u) { if (u.pathname === "/applications") return paged(items); },
};
