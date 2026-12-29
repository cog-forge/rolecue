import base from "./admin-rubrics.mjs";
// A row with many actions: one primary button and a "more" menu, so rows line up.
export default {
  ...base,
  name: "admin-rubric-menu",
  async prepare(page) {
    await page.getByRole("button", { name: /^More actions/ }).nth(1).click();
    await page.waitForTimeout(500);
  },
  selector: "main",
};
