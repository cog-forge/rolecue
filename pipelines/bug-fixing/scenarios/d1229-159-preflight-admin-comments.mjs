// Needs-revision job posting: Checks before review shows "Needs attention" when administrator comments remain, and revision banner matches the top-of-page Resubmit button.
const id = "99cc01f8-5d77-8347-9896-793e06c48be2";

export default {
  name: "d1229-159-preflight-admin-comments",
  path: `/recruiter/job-postings/${id}`,
  viewport: { width: 1280, height: 1100 },
  api(u) {
    if (u.pathname === `/recruiter/job-postings/${id}`)
      return {
        id,
        title: "Platform Engineer",
        company_name: "Lotus Systems",
        status: "rejected",
        rejection_reason: "Clarify two questions before resubmitting.",
        seniority_level: "senior",
        location: "Ho Chi Minh City",
        employment_type: "full_time",
        salary_currency: "USD",
        salary_min: 2500,
        salary_max: 4000,
        interview_duration_minutes: 30,
        target_question_count: 6,
        core_question_count: 6,
        requirements: [{ text: "Kubernetes", required: true }],
        created_at: "2026-12-20T08:00:00Z",
        updated_at: "2026-12-28T08:00:00Z",
      };
    if (u.pathname === `/job-postings/${id}/preflight`)
      return {
        job_posting_id: id,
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
    if (u.pathname === `/recruiter/job-postings/${id}/question-bank`)
      return { items: [], total: 0, grading_ready: true, coverage_blocked: false };
    if (u.pathname === "/recruiter/applications/pending-count") return { count: 0 };
  },
  selector: "main",
};
