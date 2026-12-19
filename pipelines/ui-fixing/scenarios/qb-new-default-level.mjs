import { qbankApi } from "./_qbank.mjs";
// A new question: Level should start at Junior when no default is saved.
export default {
  name: "qb-new-default-level",
  path: "/recruiter/question-bank/new",
  viewport: { width: 1280, height: 1100 },
  api: (u, m, b) => qbankApi(u, m, b),
  async prepare(page) { await page.waitForTimeout(1500); },
  selector: "section:has-text('Classification')",
};
