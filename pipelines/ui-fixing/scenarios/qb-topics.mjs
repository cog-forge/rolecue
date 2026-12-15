import { qbankApi } from "./_qbank.mjs";
// Topics tab: a branch nested 8 levels deep still offered "+", and the tab never said why top-level topics are read-only.
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const names = ["Cloud & DevOps", "CI/CD & Deployment", "Haha", "Ahihi", "SV", "Doraemon", "Goku", "Luffy"];
const topics = names.map((name, i) => ({ id: id(i + 1), parent_id: i ? id(i) : null, depth: i + 1, slug: name.toLowerCase(), name, path: "/" + names.slice(0, i + 1).join("/"), is_custom: i > 1, question_count: 0 }));
export default {
  name: "qb-topics",
  path: "/recruiter/question-bank/settings?tab=topics",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/topics") return { topics };
    return qbankApi(u, m, b);
  },
  async prepare(page) {
    // Expand the whole branch down to the deepest level.
    for (let i = 0; i < 8; i++) {
      const toggles = page.getByRole("button", { name: "Expand" });
      if (!(await toggles.count())) break;
      await toggles.first().click();
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(500);
  },
  selector: "section[aria-labelledby=topics-title]",
};
