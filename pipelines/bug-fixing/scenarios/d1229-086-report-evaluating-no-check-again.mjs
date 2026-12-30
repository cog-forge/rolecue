// Interview report in Evaluating (pending) state: auto-refresh notice shown without the redundant Check again button.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const reportId = id(86, "b");

const pendingReport = {
  interview_id: reportId,
  type: "practice",
  status: "pending",
  overall_score: null,
  started_at: "2026-12-29T10:00:00Z",
  completed_at: "2026-12-29T10:20:00Z",
  end_reason: "completed",
  summary: null,
  scoring: null,
  breakdown: null,
  graded_questions: null,
  questions: null,
};

export default {
  name: "d1229-086-report-evaluating-no-check-again",
  path: `/reports/${reportId}`,
  viewport: { width: 1100, height: 800 },
  user: candidate,
  api(url) {
    if (url.pathname === `/interviews/${reportId}/report`) return pendingReport;
  },
  selector: "section[aria-label='Your interview is being evaluated']",
};
