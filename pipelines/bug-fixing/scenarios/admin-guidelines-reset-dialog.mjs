import base from "./admin-guidelines.mjs";
// The reset confirmation: both buttons must fit inside the dialog.
export default {
  ...base,
  name: "admin-guidelines-reset-dialog",
  async prepare(page) {
    await page.getByRole("button", { name: /use defaults|reset/i }).first().click();
    await page.waitForTimeout(600);
  },
  selector: "[role=dialog]",
};
