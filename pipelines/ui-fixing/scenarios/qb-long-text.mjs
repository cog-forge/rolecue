import { qbankApi } from "./_qbank.mjs";
// Long question text: before it ran past its column and over the Status chip.
export default {
  name: "qb-long-text",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  selector: "table",
};
