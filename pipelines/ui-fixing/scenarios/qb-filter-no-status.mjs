import { qbankApi } from "./_qbank.mjs";

export default {
  name: "qb-filter-no-status",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  async prepare(page) {
    await page.getByRole("button", { name: /^Filter/i }).click();
    await page.getByRole("tab", { name: /Basic/i }).waitFor({ state: "visible" });
  },
  selector: "[data-radix-popper-content-wrapper], [role='dialog']",
};
