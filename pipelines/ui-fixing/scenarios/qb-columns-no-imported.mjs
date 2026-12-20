import { qbankApi } from "./_qbank.mjs";

export default {
  name: "qb-columns-no-imported",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  async prepare(page) {
    await page.getByRole("button", { name: /Columns/i }).click();
    await page.getByRole("menu").waitFor({ state: "visible" });
  },
  selector: "[role='menu']",
};
