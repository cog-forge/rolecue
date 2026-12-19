import { candidate, id, paged } from "./_batch-1216.mjs";
const p = (n, title, status) => ({ id: id(n, "e"), title, status, seniorityLevel: "mid", createdAt: "2026-11-13T00:00:00Z" });
const profiles = [p(1, "Backend Engineer", "confirmed"), p(2, "Backend Engineer · private draft", "draft")];
const app = (n, title, status) => ({ id: id(n, "c"), job_posting_id: id(n, "d"), job_posting_title: title, company_name: "Mekong Labs", job_posting_location: "Hà Nội", status, reject_reason: null, interview_deadline: null, can_start_interview: false, blocker: null, interview: null, created_at: "2026-12-10T08:00:00Z", updated_at: "2026-12-12T08:00:00Z" });
export default {
  name: "candidate-dashboard",
  path: "/dashboard",
  viewport: { width: 1280, height: 1000 },
  user: candidate,
  api(u) {
    if (u.pathname === "/role-profiles") return { items: profiles, pagination: { limit: 5, offset: 0, total: 2 } };
    if (u.pathname === "/applications") return paged([app(1, "Frontend Engineer", "pending"), app(2, "Backend Engineer", "interviewed")]);
    if (u.pathname === "/interviews") return { items: [], pagination: { limit: 5, offset: 0, total: 0 } };
  },
  selector: "main",
};
