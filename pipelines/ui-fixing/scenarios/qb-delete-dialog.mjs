import { user, pageApi } from "./_qbpage.mjs";
export default {
  name: "qb-delete-dialog", path: "/recruiter/question-bank/QB-27", viewport: { width: 1100, height: 700 }, user, api: pageApi,
  async prepare(page) {
    await page.getByRole("button", { name: "Question actions" }).click();
    await page.getByRole("menuitem", { name: /^(Archive|Delete)$/ }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(400);
  },
  selector: "[role=dialog]",
};
