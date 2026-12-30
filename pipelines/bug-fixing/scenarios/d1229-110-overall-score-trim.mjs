// Recruiter interview result: Overall score box keeps question count and duration, omitting the end-reason line and start/end timestamps.
const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "44444444-4444-4444-8444-000000000110";
const interviewId = "66666666-6666-4666-8666-000000000110";
const metricId = "77777777-7777-4777-8777-000000000110";

export default {
  name: "d1229-110-overall-score-trim",
  path: `/recruiter/interview-results/${postingId}/${applicationId}`,
  viewport: { width: 1280, height: 820 },
  api(u) {
    if (u.pathname === "/recruiter/grade-bands") {
      return {
        bands: [
          { up_to: 50, color: "#dc2626", label: "" },
          { up_to: 70, color: "#d97706", label: "" },
          { up_to: 100, color: "#16a34a", label: "" },
        ],
        is_default: true,
      };
    }
    if (u.pathname.endsWith(`/applications/${applicationId}`)) {
      return {
        id: applicationId,
        job_posting_id: postingId,
        job_posting_title: "Backend Engineer",
        status: "interviewed",
        submitted_at: "2026-12-28T13:00:00Z",
        candidate: {
          id: "55555555-5555-4555-8555-000000000110",
          name: "Alex Carter",
          email: "alex@example.com",
          image: null,
        },
        interview_eligible: true,
        interview_deadline: null,
        reject_reason: null,
        updated_at: "2026-12-28T13:57:00Z",
        job_posting: {
          id: postingId,
          title: "Backend Engineer",
          status: "open",
          interview_slot: 8,
          cv_approvals: 2,
        },
        cv: null,
        interview: {
          id: interviewId,
          started_at: "2026-12-28T13:56:00Z",
          completed_at: "2026-12-28T13:57:00Z",
          status: "completed",
          score: 86.67,
          score_outcome: "complete",
          record_status: "ready",
          end_reason: "completed",
        },
        final_review: null,
      };
    }
    if (u.pathname === `/interviews/${interviewId}/report`) {
      return {
        interview_id: interviewId,
        type: "recruitment",
        status: "completed",
        overall_score: 86.67,
        question_count: 2,
        started_at: "2026-12-28T13:56:00Z",
        completed_at: "2026-12-28T13:57:00Z",
        summary: "Clear, structured answers across both questions.",
        scoring: {
          method: "rubric",
          outcome: "complete",
          withheld_reason: null,
          assigned_questions: 2,
          graded_questions: 2,
          weight_total: 100,
          decimals: 2,
        },
        breakdown: [
          {
            metric_id: metricId,
            name: "Answer Relevance",
            score: 100,
            weight: 100,
            question_count: 2,
          },
        ],
        questions: [],
        graded_questions: [],
      };
    }
    if (u.pathname === `/interviews/${interviewId}/recording`) {
      return { record_status: "deleted", url: null, expires_at: null };
    }
    if (u.pathname === `/interviews/${interviewId}/transcript`) {
      return { turns: [] };
    }
  },
  selector: '[data-testid="scoring-summary"]',
};
