// An approved application whose interview had a skipped question.
import { candidate, id } from "./_batch-1216.mjs";
const application = {
  id: id(1, "c"), job_posting_id: id(1, "d"), job_posting_title: "Java Backend Engineer", company_name: "Lotus Systems",
  job_posting_location: "Ha Noi", status: "approved", reject_reason: null, interview_deadline: "2026-12-20T08:00:00Z",
  can_start_interview: false, blocker: "application_decided", created_at: "2026-12-18T08:00:00Z", updated_at: "2026-12-21T08:00:00Z",
  interview: { id: id(2, "c"), completed_at: "2026-12-19T08:30:00Z", status: "completed", end_reason: "completed" },
};
export default {
  name: "candidate-application-approved",
  path: `/applications/${application.id}`,
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api: (u) => (u.pathname === `/applications/${application.id}` ? application : undefined),
};
