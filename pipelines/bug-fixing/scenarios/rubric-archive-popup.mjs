import base from "./rubric-library-recruiter.mjs";
// The archive confirmation was a bare title and two small buttons.
export default {
  ...base,
  name: "rubric-archive-popup",
  async prepare(page) {
    await page.getByRole("tab", { name: "My rubrics" }).click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /more actions/i }).first().click();
    await page.getByRole("menuitem", { name: /archive/i }).click();
    await page.waitForTimeout(700);
  },
  selector: "[role=dialog]",
};
