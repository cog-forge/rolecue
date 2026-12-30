import { qbankApi } from "./_qbank.mjs";
// The question list had no visible way to sort (only hidden click targets on three headers).
export default {
  name: "qb-sort-menu",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  selector: 'xpath=//input[contains(@placeholder,"Search questions")]/ancestor::div[contains(@class,"flex-wrap")][1]',
};
