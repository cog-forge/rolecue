// Account Usage card: add custom From -> To date range filter alongside 7d / 30d / 90d presets.
import { candidate, id, paged } from "./_batch-1216.mjs";

const p = (n, title, status) => ({
  id: id(n, "e"),
  title,
  status,
  seniorityLevel: "mid",
  createdAt: "2026-11-13T00:00:00Z",
});
const profiles = [
  p(1, "Backend Engineer", "confirmed"),
  p(2, "Frontend Engineer", "draft"),
];

export default {
  name: "account-usage-range",
  path: "/dashboard",
  viewport: { width: 1280, height: 900 },
  user: candidate,
  api(u) {
    if (u.pathname === "/account/usage") {
      const from = u.searchParams.get("from");
      const to = u.searchParams.get("to");
      const windowDays = parseInt(u.searchParams.get("window") ?? "30", 10) || 30;
      return {
        window_days: windowDays,
        ...(from && to ? { from, to } : {}),
        role: "candidate",
        quotas: [
          { key: "daily_ai_actions", label: "Daily AI Actions", used: 4, limit: 30 },
          { key: "active_role_profiles", label: "Active Role Profiles", used: 2, limit: 10 },
        ],
        candidate: {
          practice_sessions_total: 6,
          practice_sessions_completed: 5,
          questions_answered: 24,
          total_speaking_ms: 812000,
          active_days_in_window: 5,
          coins_spent_in_window: 25,
          role_profiles_count: 2,
          applications_count: 3,
        },
      };
    }
    if (u.pathname === "/role-profiles")
      return { items: profiles, pagination: { limit: 5, offset: 0, total: 2 } };
    if (u.pathname === "/applications") return paged([]);
    if (u.pathname === "/interviews")
      return { items: [], pagination: { limit: 5, offset: 0, total: 0 } };
  },
  selector: 'section:has(h2:text("Account Usage"))',
};
