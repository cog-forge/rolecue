import { candidate, id, paged } from "./_batch-1216.mjs";

const sessions = [
  { n: 1, date: "2026-12-20T13:24:00Z", score: 0 },
  { n: 2, date: "2026-12-18T10:00:00Z", score: 97.75 },
  { n: 3, date: "2026-11-25T10:00:00Z", score: 34.5 },
  { n: 4, date: "2026-11-11T10:00:00Z", score: 42.0 },
].map(({ n, date, score }) => ({
  id: id(n, "b"),
  type: "practice",
  started_at: date,
  completed_at: date,
  evaluation_status: "completed",
  status: "completed",
  score,
  score_outcome: "complete",
  role_profile_id: id(1, "e"),
  role_profile_title: "Backend Engineer Intern (Go)",
  application_id: null,
  job_posting_title: null,
}));

export default {
  name: "practice-progress-compact",
  path: "/dashboard",
  viewport: { width: 1280, height: 900 },
  user: candidate,
  api(u) {
    if (u.pathname === "/role-profiles")
      return {
        items: [
          {
            id: id(1, "e"),
            title: "Backend Engineer Intern (Go)",
            status: "confirmed",
            seniorityLevel: "intern",
            createdAt: "2026-11-13T00:00:00Z",
          },
        ],
        pagination: { limit: 5, offset: 0, total: 1 },
      };
    if (u.pathname === "/applications") return paged([]);
    if (u.pathname === "/interviews") return paged(sessions);
  },
  selector: "section:has-text('Practice progress')",
};
