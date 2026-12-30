import { qbankApi } from "./_qbank.mjs";
// Question Bank settings menu: too big, group names, and a hover colour that blends into the panel.
export default {
  name: "qb-settings-menu",
  path: "/recruiter/question-bank/settings?tab=labels",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  async prepare(page) {
    await page.getByRole("tab", { name: "Difficulty" }).hover();
    await page.waitForTimeout(500);
  },
  selector: "[role=tablist]",
};
