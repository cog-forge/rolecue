// Needs-revision job posting: revision banner copy aligns with top-of-page Resubmit button.
import { postingBankApi, postingId, posting } from "./_posting-bank.mjs";
import { listed } from "./_batch-1216.mjs";

export default {
  name: "d1229-159-preflight-admin-comments",
  path: `/recruiter/job-postings/${postingId}`,
  viewport: { width: 1280, height: 680 },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}`)
      return {
        ...posting,
        id: postingId,
        title: "Platform Engineer",
        status: "rejected",
        rejection_reason: "Clarify two questions before resubmitting.",
        core_question_count: 6,
      };
    if (u.pathname === `/job-postings/${postingId}/interview-capacity`)
      return {
        interview_slot: null,
        funded: false,
        price_per_slot: 20,
        cv_approvals: 0,
        consumed: 0,
        available_to_approve: 0,
        refundable: 0,
        posting_status: "rejected",
        refunded: null,
      };
    if (u.pathname === `/job-postings/${postingId}/preflight`)
      return {
        job_posting_id: postingId,
        readiness_score: 70,
        ready_to_submit: true,
        submission_count: 1,
        last_reject_reason: "Clarify two questions before resubmitting.",
        seniority_level: "senior",
        required_skill_count: 1,
        recommended_max_required: 7,
        checks: [
          {
            code: "grading_complete",
            status: "pass",
            title: "All 6 questions have rubrics & expected answers",
            detail: "Grading configuration is complete.",
            params: { count: 6 },
          },
          {
            code: "admin_comments_present",
            status: "warn",
            title: "2 questions have administrator comments",
            detail:
              "Address the comments before you submit again, to avoid another rejection.",
            params: { count: 2 },
          },
        ],
      };
    if (u.pathname === "/voices") return listed([]);
    if (u.pathname === "/inventory/avatars") return listed([]);
    if (u.pathname === "/recruiter/applications/pending-count")
      return { count: 0 };
    return postingBankApi(u, m, b);
  },
};
