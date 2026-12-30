// Candidate Dashboard: "What to work on" omits 100/100 skills and Usage labels "5 / 5 completed".
const sessionId = "11111111-1111-4111-8111-111111111111";

export default {
  name: "d1229-158-dashboard-focus-usage",
  path: "/dashboard",
  viewport: { width: 1280, height: 1100 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === "/interviews")
      return {
        items: [
          {
            id: sessionId,
            type: "practice",
            status: "completed",
            evaluation_status: "completed",
            score: 88,
            score_outcome: "complete",
            started_at: "2026-12-28T08:00:00Z",
            completed_at: "2026-12-28T08:30:00Z",
            role_profile_title: "Backend Engineer",
            job_posting_title: null,
            application_id: null,
          },
        ],
        total: 1,
        page: 1,
        page_size: 20,
      };
    if (u.pathname === `/interviews/${sessionId}/report`)
      return {
        interview_id: sessionId,
        type: "practice",
        status: "completed",
        overall_score: 88,
        started_at: "2026-12-28T08:00:00Z",
        completed_at: "2026-12-28T08:30:00Z",
        summary: "Solid technical session.",
        breakdown: [
          {
            metric_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
            name: "System Design",
            score: 74,
            weight: 0.4,
          },
          {
            metric_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
            name: "Depth of Understanding",
            score: 82,
            weight: 0.3,
          },
          {
            metric_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
            name: "Communication Clarity",
            score: 100,
            weight: 0.3,
          },
        ],
        questions: [],
        graded_questions: [],
      };
    if (u.pathname === "/account/usage")
      return {
        quotas: [
          { key: "daily_ai_actions", label: "AI actions", used: 3, limit: 100 },
        ],
        candidate: {
          practice_sessions_completed: 5,
          practice_sessions_total: 5,
          questions_answered: 24,
          total_speaking_ms: 915000,
          active_days_in_window: 4,
        },
        recruiter: null,
      };
    if (u.pathname === "/role-profiles")
      return { items: [], pagination: { limit: 10, offset: 0, total: 0 } };
    if (u.pathname === "/applications")
      return { items: [], total: 0, page: 1, page_size: 20 };
  },
  fullPage: true,
  selector: "main",
};
