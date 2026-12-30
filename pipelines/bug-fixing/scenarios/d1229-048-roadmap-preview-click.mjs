// Learning Roadmaps overview: hovering a roadmap row no longer auto-opens Preview topics.
import base from "./roadmaps-overview.mjs";

export default {
  ...base,
  name: "d1229-048-roadmap-preview-click",
  async prepare(page) {
    const row = page.locator("article[data-roadmap-preview]").first();
    await row.hover();
    await page.waitForTimeout(400);
  },
  selector:
    "section[aria-labelledby='all-roadmaps'], ul[aria-label='All roadmaps'], main",
};
