// Empty Candidate Dashboard: null score em-dash renders in light muted sans font instead of heavy bold Baloo pill.
export default {
  name: "d1229-163-empty-score-dash",
  path: "/dashboard",
  viewport: { width: 1280, height: 820 },
  user: { role: "candidate", full_name: "New Candidate" },
  api(u) {
    if (u.pathname === "/interviews")
      return { items: [], total: 0, page: 1, page_size: 20 };
    if (u.pathname === "/role-profiles")
      return { items: [], pagination: { limit: 10, offset: 0, total: 0 } };
    if (u.pathname === "/applications")
      return { items: [], total: 0, page: 1, page_size: 20 };
    if (u.pathname === "/account/usage")
      return {
        quotas: [],
        candidate: {
          practice_sessions_completed: 0,
          practice_sessions_total: 0,
          questions_answered: 0,
          total_speaking_ms: 0,
          active_days_in_window: 0,
        },
        recruiter: null,
      };
  },
  selector: "main",
};
