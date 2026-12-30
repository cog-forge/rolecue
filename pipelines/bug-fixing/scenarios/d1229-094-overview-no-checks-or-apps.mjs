// Job posting Overview (pending): remove "Checks before review" and empty "Applications" blocks.
import { postingBankApi, postingId, posting } from "./_posting-bank.mjs";
import { listed } from "./_batch-1216.mjs";

export default {
  name: "d1229-094-overview-no-checks-or-apps",
  path: `/recruiter/job-postings/${postingId}`,
  viewport: { width: 1280, height: 1100 },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}`)
      return { ...posting, core_question_count: 0 };
    if (u.pathname === `/job-postings/${postingId}/interview-capacity`)
      return {
        interview_slot: null,
        funded: false,
        price_per_slot: 5,
        cv_approvals: 0,
        consumed: 0,
        available_to_approve: 0,
        refundable: 0,
        posting_status: "pending",
        refunded: null,
      };
    if (u.pathname === `/job-postings/${postingId}/applications`)
      return { items: [], pagination: { limit: 1, offset: 0, total: 0 } };
    if (u.pathname === "/voices") return listed([]);
    if (u.pathname === "/inventory/avatars") return listed([]);
    if (u.pathname.includes("/preflight"))
      return {
        readiness_score: 50,
        ready_to_submit: false,
        seniority_level: "senior",
        required_skill_count: 1,
        recommended_max_required: 6,
        checks: [
          {
            code: "jd_present",
            status: "pass",
            severity: "info",
            message: "Job description provided",
          },
          {
            code: "questions_missing",
            status: "fail",
            severity: "warning",
            message: "Add interview questions",
          },
        ],
      };
    return postingBankApi(u, m, b);
  },
  fullPage: true,
  selector: "main",
};
