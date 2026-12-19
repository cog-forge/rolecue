import base from "./admin-rubrics.mjs";
import { id } from "./_batch-1216.mjs";
const detail = {
  id: id(1, "1"), name: "Compare options and choose", description: "For questions that ask the candidate to compare approaches.", question_type: "comparison_choice",
  scope: "system", is_active: true, updated_at: "2026-12-13T06:00:00Z", created_at: "2026-12-13T06:00:00Z", criteria_count: 1, max_points: 3,
  is_own: false, can_manage: true, locked: true, reference_count: 16,
  criteria: [{ id: id(9, "2"), metric_id: id(9, "2"), metric_name: "Accuracy", name: "Accuracy", max_points: 3, scoring_guide: "0 absent; 3 complete" }],
};
// A locked rubric opened read-only: the notice must be a slim bar, not a tall block.
export default {
  ...base,
  name: "admin-rubric-details",
  api(u, m, b) {
    if (u.pathname === "/evaluation-metrics") return { items: [{ id: id(9, "2"), name: "Accuracy" }] };
    if (u.pathname.startsWith("/rubrics/")) return detail;
    return base.api(u, m, b);
  },
  async prepare(page) {
    await page.getByRole("button", { name: /^View$/ }).first().click();
    await page.waitForTimeout(1500);
  },
  selector: "main",
};
