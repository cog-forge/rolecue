import { user, pageApi } from "./_qbpage.mjs";
export default {
  name: "qb-delete-menu", path: "/recruiter/question-bank/QB-27", viewport: { width: 1100, height: 560 }, user, api: pageApi,
  async prepare(page) {
    await page.getByRole("button", { name: "Question actions" }).click();
    await page.waitForTimeout(400);
  },
};
