// Recruiter Question Bank Library: tighter corner radius (rounded-lg) on the questions table container.
import { qbankApi } from "./_qbank.mjs";

export default {
  name: "d1229-092-qbank-table-radius",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  selector: "div.overflow-x-auto:has(table)",
};
