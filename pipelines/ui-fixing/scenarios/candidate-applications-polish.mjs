import { candidate, id, paged } from "./_batch-1216.mjs";

const fiveHoursLater = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString();

const app = (n, title, company, status, extra = {}) => ({
  id: id(n, "c"),
  job_posting_id: id(n, "d"),
  job_posting_title: title,
  company_name: company,
  job_posting_location: "Hà Nội",
  status,
  reject_reason: null,
  interview_deadline: null,
  can_start_interview: false,
  blocker: null,
  interview: null,
  created_at: "2026-12-17T08:00:00Z",
  updated_at: "2026-12-17T08:00:00Z",
  ...extra,
});

const items = [
  app(1, "QA Automation Engineer at Lantern Digital", "Lantern Digital", "interview_eligible", {
    job_posting_location: "Remote",
    can_start_interview: true,
    interview_deadline: fiveHoursLater,
  }),
  app(2, "Frontend Engineer at Mekong Labs", "Mekong Labs", "rejected", {
    reject_reason: "The 24-hour interview window expired.",
    interview_deadline: "2026-12-18T08:00:00Z",
  }),
  app(3, "Platform Engineer at Mekong Labs", "Mekong Labs", "interviewed"),
];

export default {
  name: "candidate-applications-polish",
  path: "/applications",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(u) {
    if (u.pathname === "/applications") return paged(items);
  },
  selector: "ul[aria-label]",
};
