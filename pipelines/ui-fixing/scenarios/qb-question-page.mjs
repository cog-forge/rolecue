import { qbankApi, item } from "./_qbank.mjs";
const q = item(27, { content: "aa", expected_answer: "aa", status: "ready" });
export default {
  name: "qb-question-page", path: "/recruiter/question-bank/QB-27", viewport: { width: 1280, height: 900 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" },
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/QB-27") return q;
    if (u.pathname === "/recruiter/question-bank/custom-fields") return { fields: [] };
    return qbankApi(u, m, b);
  },
  async prepare(page) {
    await page.getByRole("button", { name: "Question actions" }).click();
    await page.waitForTimeout(400);
  },
};
