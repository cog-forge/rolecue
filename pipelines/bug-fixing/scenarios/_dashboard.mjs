import { candidate, id, paged, wallet } from "./_batch-1216.mjs";
const sessions = [98, 55, 99, 12].map((score, i) => ({
  id: id(i + 1, "b"), type: "practice", started_at: `2026-12-${16 - i}T08:00:00Z`, completed_at: `2026-12-${16 - i}T08:30:00Z`,
  evaluation_status: "completed", status: "completed", score, score_outcome: "complete", role_profile_title: "Senior Backend Developer",
  job_posting_title: null, application_id: null,
}));
export const usage = {
  window_days: 30,
  quotas: [{ key: "daily_ai_actions", label: "Daily AI Actions", used: 3, limit: 100 }],
  candidate: { practice_sessions_total: 9, practice_sessions_completed: 9, questions_answered: 49, total_speaking_ms: 26000,
    active_days_in_window: 9, coins_spent_in_window: 45, role_profiles_count: 1, applications_count: 2 },
  recruiter: null,
};
export const dashboard = {
  path: "/dashboard",
  user: candidate,
  api(u) {
    if (u.pathname === "/wallet") return wallet;
    if (u.pathname === "/interviews") return paged(sessions);
    if (u.pathname === "/applications") return paged([]);
    if (u.pathname === "/role-profiles") return { items: [], pagination: { limit: 3, offset: 0, total: 0 } };
    if (u.pathname.includes("account-usage") || u.pathname.includes("usage")) return usage;
  },
};
