// Candidate dashboard: an unfinished practice session names its state once (badge), not also after the date.
import { candidate, id, paged, wallet } from "./_batch-1216.mjs";
import { usage } from "./_dashboard.mjs";

const row = (n, day, status, evalStatus, title) => ({
  id: id(n, "b"),
  type: "practice",
  started_at: `2026-12-${day}T08:00:00Z`,
  completed_at: status === "completed" ? `2026-12-${day}T08:25:00Z` : null,
  end_reason: status === "completed" ? "completed" : null,
  evaluation_status: evalStatus,
  status,
  score: null,
  score_outcome: null,
  role_profile_title: title,
  job_posting_title: null,
  application_id: null,
});
const sessions = [
  row(1, 20, "in_progress", "pending", "Senior Backend Developer"),
  row(2, 19, "completed", "pending", "Frontend Engineer"),
  row(3, 18, "completed", "failed", "Data Analyst"),
];

export default {
  name: "d1229-126-practice-status-once",
  path: "/dashboard",
  viewport: { width: 1280, height: 1000 },
  user: candidate,
  api(u) {
    if (u.pathname === "/wallet") return wallet;
    if (u.pathname === "/interviews") return paged(sessions);
    if (u.pathname === "/applications") return paged([]);
    if (u.pathname === "/role-profiles")
      return { items: [], pagination: { limit: 3, offset: 0, total: 0 } };
    if (u.pathname.includes("usage")) return usage;
  },
  selector:
    "xpath=(//main//*[self::section or self::div][.//li][.//*[contains(text(),'Senior Backend Developer')]])[last()]",
};
