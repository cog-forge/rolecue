import { candidate, id } from "./_batch-1216.mjs";
const profile = (n, title, status) => ({ id: id(n, "e"), title, status, seniorityLevel: "mid", createdAt: "2026-11-13T00:00:00Z" });
const profiles = [
  profile(1, "Backend Engineer", "confirmed"),
  profile(2, "Backend Engineer · private draft", "draft"),
  profile(3, "Backend Engineer · alternate target", "confirmed"),
];
const item = (n, title, score, q, st) => ({ id: id(n, "f"), title, description: "Practise the core ideas.", position: n, score, evidence_question_count: q, learning_status: st, last_evaluated_at: score === null ? null : "2026-12-16T12:44:00Z" });
const roadmap = (n) => ({
  id: id(n, "a"), role_profile_id: id(n, "e"), generation_status: "ready", learning_status: "in_progress", progress_percent: 25,
  completed_items: 1, total_items: 4, practice_started: true, update_state: "up_to_date", pending_result_count: 0, window_size: 5, achieved_threshold: 80,
  items: [item(1, "Observability", 96.43, 2, "in_progress"), item(2, "Databases", 88, 5, "achieved"), item(3, "Caching", null, 0, "not_started"), item(4, "Queues", null, 0, "not_started")],
});
export default {
  name: "roadmaps-overview",
  path: "/roadmaps",
  viewport: { width: 1280, height: 1000 },
  user: candidate,
  api(u) {
    if (u.pathname === "/role-profiles") return { items: profiles, pagination: { limit: 20, offset: 0, total: profiles.length } };
    const m = u.pathname.match(/^\/role-profiles\/(.+)\/roadmap$/);
    if (m) return roadmap(profiles.findIndex((p) => p.id === m[1]) + 1 || 1);
  },
  selector: "main",
};
