import { qbankApi, item } from "./_qbank.mjs";
export const q27 = item(27, { content: "Explain how closures capture variables in Go.", expected_answer: "They capture by reference.", status: "ready" });
export const user = { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" };
export function pageApi(u, m, b) {
  if (u.pathname === "/recruiter/question-bank/QB-27") return q27;
  if (u.pathname === "/recruiter/question-bank/custom-fields") return { fields: [] };
  return qbankApi(u, m, b);
}
