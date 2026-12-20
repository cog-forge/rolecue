import { user, pageApi } from "./_qbpage.mjs";
export default {
  name: "qb-duplicate-changed", path: "/recruiter/question-bank/new?from=QB-27", viewport: { width: 1200, height: 800 }, user, api: pageApi, wait: 4000,
  async prepare(page, label) {
    if (label === "before") return;
    await page.getByLabel("Question").first().fill("Explain how closures capture loop variables in Go 1.22.");
    await page.waitForTimeout(500);
  },
};
