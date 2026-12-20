import { api, postingId } from "./_admin-posting.mjs";
export default {
  name: "admin-approve-dialog", path: `/admin/job-postings/${postingId}`, viewport: { width: 1280, height: 900 }, user: { role: "admin", full_name: "Admin" }, api, wait: 4000,
  async prepare(page) {
    await page.getByRole("button", { name: /^Approve/ }).first().click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(600);
  },
  selector: "[role=dialog]",
};
