import { qbankApi } from "./_qbank.mjs";
// The Updated column header had a sort toggle nobody asked for.
export default {
  name: "qb-updated-plain",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  selector: "xpath=//thead",
};
