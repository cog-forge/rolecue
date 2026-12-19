const values = { tone: "challenging", question_length: "concise", follow_up_max: 1, follow_up_focus: "vague_only", avoid_topics: ["compensation", "personal_life", "politics_religion"] };
const defaults = { tone: "neutral", question_length: "standard", follow_up_max: null, follow_up_focus: "standard", avoid_topics: [] };
export default {
  name: "admin-guidelines",
  path: "/admin/interview-guidelines",
  viewport: { width: 1280, height: 1100 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/interview-guidelines")
      return { version: 3, values, defaults, effective_follow_up_ceiling: 1, updated_at: "2026-12-16T09:00:00Z", updated_by_name: "Admin" };
  },
  selector: "main",
};
