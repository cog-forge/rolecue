import { qbankApi } from "./_qbank.mjs";
// Filter dialog: the RQL tab (a text query language) whose errors only said "syntax error".
export default {
  name: "qb-filter-rql",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  async prepare(page) {
    await page.getByRole("button", { name: /^Filter/ }).click();
    await page.getByRole("tab", { name: "Basic" }).waitFor();
    await page.waitForTimeout(500);
  },
  selector: "[role=dialog]",
};
