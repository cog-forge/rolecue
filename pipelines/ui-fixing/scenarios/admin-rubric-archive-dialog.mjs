import base from "./admin-rubrics.mjs";
// The archive confirmation: buttons must stay inside the dialog.
export default {
  ...base,
  name: "admin-rubric-archive-dialog",
  async prepare(page) {
    await page.getByRole("button", { name: /archive/i }).first().click();
    await page.waitForTimeout(600);
  },
  selector: "[role=dialog]",
};
