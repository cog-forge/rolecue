import { candidate, id } from "./_batch-1216.mjs";
const profileId = id(1, "e");
const item = (n, title, score, questions, status) => ({
  id: id(n, "f"), title, description: "Study the core services and practise explaining the trade-offs.", position: n, score,
  evidence_question_count: questions, learning_status: status, last_evaluated_at: score === null ? null : "2026-12-16T12:44:00Z",
});
const roadmap = {
  id: id(1, "a"), role_profile_id: profileId, generation_status: "ready", learning_status: "in_progress", progress_percent: 0,
  completed_items: 0, total_items: 3, practice_started: true, update_state: "up_to_date", pending_result_count: 0,
  window_size: 5, achieved_threshold: 80,
  items: [item(1, "AWS Cloud Services", 0, 2, "in_progress"), item(2, "Search with Elasticsearch", 21.43, 1, "in_progress"), item(3, "Java Backend Development", null, 0, "not_started")],
};
export default {
  name: "roadmap-average",
  path: `/role-profiles/${profileId}/roadmap`,
  viewport: { width: 1280, height: 900 },
  user: candidate,
  api(u) {
    if (u.pathname === `/role-profiles/${profileId}/roadmap`) return roadmap;
    if (u.pathname === `/role-profiles/${profileId}`)
      return { id: profileId, title: "Senior Backend Developer", hasOriginalDocument: false, rawText: "Java", seniorityLevel: "senior", requirements: [], refinementNote: "", status: "confirmed", createdAt: "2026-11-13T00:00:00Z" };
  },
  selector: "section:has-text('Your practice, topic by topic')",
};
