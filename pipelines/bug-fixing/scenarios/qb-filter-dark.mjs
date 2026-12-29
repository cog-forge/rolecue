import { qbankApi } from "./_qbank.mjs";
// Active Filter button in dark mode: dark text on a dark fill.
const ast = Buffer.from(JSON.stringify({ field: "difficulty", op: "in", values: ["hard"] })).toString("base64url");
export default {
  name: "qb-filter-dark",
  path: "/recruiter/question-bank?f=" + ast,
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  async prepare(page) {
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(600);
  },
  selector: 'xpath=//input[contains(@placeholder,"Search questions")]/ancestor::div[contains(@class,"flex-wrap")][1]',
};
