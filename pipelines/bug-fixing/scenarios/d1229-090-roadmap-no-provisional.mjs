// Learning Roadmaps: remove the "Provisional" label beside topic scores with fewer than windowSize questions.
import base from "./roadmaps-overview.mjs";

export default {
  ...base,
  name: "d1229-090-roadmap-no-provisional",
  async prepare(page) {
    const toggle = page
      .getByRole("button", { name: /preview topics/i })
      .first();
    if (await toggle.isVisible()) {
      await toggle.click();
      await page.waitForTimeout(300);
    }
  },
  selector: "article[data-roadmap-preview]",
};
