// Recruiter opens Command Search (Ctrl+K) and searches for "Interview Results" or "Profile".
// Sub-tabs from workspaceSections and personal Profile / Account Security pages appear in results.
export default {
  name: "d1229-143-command-search",
  path: "/recruiter",
  viewport: { width: 1280, height: 900 },
  api(u) {
    if (u.pathname === "/recruiter/overview")
      return {
        attention: [],
        top_postings: [],
        stats: {
          active_postings: 2,
          total_applications: 8,
          completed_interviews: 4,
        },
      };
    if (u.pathname === "/wallet")
      return {
        balance: 200,
        currency: "COIN",
        updated_at: "2026-12-20T08:00:00Z",
      };
  },
  async prepare(page) {
    await page.keyboard.press("Control+k");
    const input = page.locator("[role='dialog'] input[role='combobox']");
    await input.waitFor();
    await input.fill("Results");
    await page.waitForTimeout(400);
  },
  selector: "[role='dialog']",
};
