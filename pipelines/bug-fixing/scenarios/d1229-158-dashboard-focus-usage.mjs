// Candidate Dashboard: "What to work on" omits 100/100 skills and Usage labels "5 / 5 completed".
const sessionId = "11111111-1111-4111-8111-111111111111";

export default {
  name: "d1229-158-dashboard-focus-usage",
  path: "/dashboard",
  viewport: { width: 1280, height: 1100 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === "/interviews/history")
      return {
        items: [
          {
            id: sessionId,
            type: "practice",
            status: "completed",
            score: 88,
            score_outcome: "complete",
            started_at: "2026-12-28T08:00:00Z",
            completed_at: "2026-12-28T08:30:00Z",
            role_profile_id: "22222222-2222-4222-8222-222222222222",
            role_profile_title: "Backend Engineer",
          },
        ],
        total: 1,
      };
    if (u.pathname === `/interviews/${sessionId}/report`)
      return {
        id: sessionId,
        type: "practice",
        status: "completed",
        score: 88,
        breakdown: [
          { metric_id: "m1", name: "System Design", score: 74, weight: 0.4 },
          {
            metric_id: "m2",
            name: "Depth of Understanding",
            score: 82,
            weight: 0.3,
          },
          {
            metric_id: "m3",
            name: "Communication Clarity",
            score: 100,
            weight: 0.3,
          },
        ],
      };
    if (u.pathname === "/analytics/account-usage")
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
    if (u.pathname === "/role-profiles") return { items: [], total: 0 };
    if (u.pathname === "/candidate/applications")
      return { items: [], total: 0 };
    if (u.pathname === "/analytics/practice-progress")
      return {
        points: [],
        latest_complete_score: 88,
        best_score: 88,
        sessions_count: 5,
      };
  },
  selector: "main",
};
