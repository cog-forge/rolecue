import { qbankApi } from "./_qbank.mjs";
// The settings menu: each group folds away like a menu with sub menus.
export default {
  name: "qb-settings-fold",
  path: "/recruiter/question-bank/settings?tab=labels",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  async prepare(page) {
    const groups = page.getByRole("button", { name: /question values/i });
    if (await groups.count()) { await groups.first().click(); await page.waitForTimeout(400); }
  },
  selector: "[role=tablist]",
};
