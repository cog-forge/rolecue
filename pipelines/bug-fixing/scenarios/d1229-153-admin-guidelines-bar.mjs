// Admin Interview Guidelines: action bar sits at top of form (not overlapping Follow-ups per question) and singular "1 follow-up / question" is used.
const values = {
  tone: "friendly",
  question_length: "concise",
  follow_up_max: 1,
  follow_up_focus: "vague_only",
  avoid_topics: ["personal_life", "politics_religion"],
};
const defaults = {
  tone: "neutral",
  question_length: "standard",
  follow_up_max: null,
  follow_up_focus: "standard",
  avoid_topics: [],
};

export default {
  name: "d1229-153-admin-guidelines-bar",
  path: "/admin/interview-guidelines",
  viewport: { width: 1280, height: 900 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/interview-guidelines")
      return {
        version: 4,
        values,
        defaults,
        effective_follow_up_ceiling: 1,
        updated_at: "2026-09-20T09:29:00Z",
        updated_by_name: "Admin",
      };
  },
  selector: "main",
};
