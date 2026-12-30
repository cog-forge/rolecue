import base from "./admin-posting-review.mjs";
export default {
  ...base,
  name: "d1229-022-approve-dialog",
  viewport: { width: 900, height: 600 },
  wait: 6000,
  selector: "[role=dialog]",
  async prepare(page) {
    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(600);
  },
};
