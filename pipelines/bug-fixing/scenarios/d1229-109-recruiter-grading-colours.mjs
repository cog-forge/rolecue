// Recruiter interview result: question and criterion points use the recruiter's saved grading colour bands, including skipped questions (0 / max).
const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "44444444-4444-4444-8444-000000000109";
const interviewId = "66666666-6666-4666-8666-000000000109";
const metricId = "77777777-7777-4777-8777-000000000109";

export default {
  name: "d1229-109-recruiter-grading-colours",
  path: `/recruiter/interview-results/${postingId}/${applicationId}`,
  viewport: { width: 1280, height: 900 },
  api(u) {
    if (u.pathname === "/recruiter/grade-bands") {
      return {
        bands: [
          { up_to: 30, color: "#2563EB", label: "Needs work" },
          { up_to: 75, color: "#D97706", label: "Developing" },
          { up_to: 100, color: "#15803D", label: "Strong" },
        ],
        is_default: false,
      };
    }
    if (u.pathname.endsWith(`/applications/${applicationId}`)) {
      return {
        id: applicationId,
        job_posting_id: postingId,
        job_posting_title: "Java Backend Engineer",
        status: "interviewed",
        submitted_at: "2026-12-20T08:00:00Z",
        candidate: {
          id: "55555555-5555-4555-8555-000000000109",
          name: "Alex Carter",
          email: "alex@example.com",
          image: null,
        },
        interview_eligible: true,
        interview_deadline: null,
        reject_reason: null,
        updated_at: "2026-12-21T08:00:00Z",
        job_posting: {
          id: postingId,
          title: "Java Backend Engineer",
          status: "open",
          interview_slot: 8,
          cv_approvals: 2,
        },
        cv: null,
        interview: {
          id: interviewId,
          started_at: "2026-12-21T08:00:00Z",
          completed_at: "2026-12-21T08:15:00Z",
          status: "completed",
          score: 40,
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
        overall_score: 40,
        question_count: 2,
        started_at: "2026-12-21T08:00:00Z",
        completed_at: "2026-12-21T08:15:00Z",
        summary: "Answered the first question strongly and skipped the second.",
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
            name: "Technical Accuracy",
            score: 40,
            weight: 100,
            question_count: 2,
          },
        ],
        questions: [
          {
            position: 1,
            question_number: 1,
            kind: "core",
            question:
              "What is the difference between Maven and Gradle as build tools for Java projects?",
            answer: "Gradle uses an incremental build cache and Groovy/Kotlin DSL.",
            feedback: null,
          },
          {
            position: 2,
            question_number: 2,
            kind: "core",
            question:
              "What accessibility checks are mandatory for modal dialogs in web applications?",
            answer: null,
            feedback: null,
          },
        ],
        graded_questions: [
          {
            question_number: 1,
            status: "graded",
            rubric_name: "Compare build tools",
            difficulty: "medium",
            total: 80,
            earned: 8,
            max: 10,
            metrics: [
              {
                metric_id: metricId,
                name: "Technical Accuracy",
                earned: 8,
                max: 10,
                score: 80,
              },
            ],
            criteria: [
              {
                criterion_id: "99999999-9999-4999-8999-000000000109",
                name: "Explains incremental build model",
                metric_id: metricId,
                metric_name: "Technical Accuracy",
                points: 8,
                max_points: 10,
                evidence:
                  "Gradle uses an incremental build cache and Groovy/Kotlin DSL.",
                evidence_position: 1,
                feedback: "Clear and accurate comparison.",
              },
            ],
          },
          {
            question_number: 2,
            status: "skipped",
            rubric_name: null,
            difficulty: "easy",
            total: 0,
            earned: 0,
            max: 10,
            metrics: [],
            criteria: [],
          },
        ],
      };
    }
    if (u.pathname === `/interviews/${interviewId}/recording`) {
      return { record_status: "deleted", url: null, expires_at: null };
    }
    if (u.pathname === `/interviews/${interviewId}/transcript`) {
      return { turns: [] };
    }
  },
  async prepare(page) {
    await page.getByTestId("question-skipped").scrollIntoViewIfNeeded();
  },
  selector: "xpath=(//h3[contains(.,'Grading by question')]|//h2[contains(.,'Grading by question')])/ancestor::*[.//ol][1]",
};
