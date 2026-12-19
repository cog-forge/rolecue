import { id } from "./_batch-1216.mjs";
const rubric = (n, name, desc, type, locked, active = true) => ({
  id: id(n, "1"), name, description: desc, question_type: type, scope: "system", is_active: active, updated_at: "2026-12-13T06:00:00Z",
  created_at: "2026-12-13T06:00:00Z", criteria_count: 4 + (n % 2), max_points: 10 + n, is_own: false, can_manage: !locked, locked,
  reference_count: locked ? 16 : 0, criteria: [],
});
const items = [
  rubric(1, "Compare options and choose", "For questions that ask the candidate to compare two or more approaches and pick one for a situation. Score against the expected answer of the question; accept equivalent wording.", "comparison_choice", true),
  rubric(2, "Copy of Compare options and choose", "For questions that ask the candidate to compare two or more approaches and pick one for a situation.", "comparison_choice", false),
  rubric(3, "Describe hands-on technical experience", "For questions that ask the candidate to describe real work they did. Score against the expected answer of the question.", "technical_experience", true),
  rubric(4, "Diagnose and resolve a scenario", "For questions that describe a problem, failure or debugging situation and ask how the candidate would find and fix it.", "scenario_debugging", true),
];
export default {
  name: "admin-rubrics",
  path: "/admin/rubrics",
  viewport: { width: 1280, height: 900 },
  user: { role: "admin", full_name: "Admin" },
  api(u) { if (u.pathname === "/rubrics") return { items, pagination: { limit: 20, offset: 0, total: items.length } }; },
  selector: "main",
};
