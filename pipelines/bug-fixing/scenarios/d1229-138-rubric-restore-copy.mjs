// Rubric Library: Restore confirmation dialog uses Restore-specific copy instead of Archive copy.
const rubricId = "66666666-6666-4666-8666-666666666666";
const archivedRubric = {
  id: rubricId,
  name: "System Design Rubric",
  description: "Evaluates architecture, scalability, and trade-off reasoning.",
  question_type: "practical",
  scope: "system",
  is_active: false,
  created_at: "2026-12-01T08:00:00Z",
  updated_at: "2026-12-20T08:00:00Z",
  criteria_count: 3,
  max_points: 15,
  is_own: true,
  can_manage: true,
  locked: false,
  reference_count: 0,
};

export default {
  name: "d1229-138-rubric-restore-copy",
  path: "/admin/rubrics",
  viewport: { width: 1280, height: 820 },
  user: { role: "admin", full_name: "Ada Admin", email: "admin@example.com" },
  api(u) {
    if (u.pathname === "/rubrics") {
      const status = u.searchParams.get("status");
      if (status === "archived") {
        return { items: [archivedRubric], pagination: { total: 1 } };
      }
      return { items: [], pagination: { total: 0 } };
    }
    if (u.pathname === "/rubrics/metrics") {
      return { items: [] };
    }
  },
  async prepare(page) {
    await page
      .getByRole("button", { name: /^archived/i })
      .first()
      .click();
    await page.waitForTimeout(500);
    await page
      .getByRole("button", { name: /restore/i })
      .first()
      .click();
    await page.getByRole("dialog").waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
  },
  selector: "[role='dialog']",
};
