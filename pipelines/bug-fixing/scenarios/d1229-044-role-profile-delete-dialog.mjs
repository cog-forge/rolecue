// Candidate Role Profile delete confirmation dialog: fixed width, aligned header, concise copy.
import base from "./role-profiles-list.mjs";

export default {
  ...base,
  name: "d1229-044-role-profile-delete-dialog",
  async prepare(page) {
    await page
      .getByRole("button", {
        name: "Delete Backend Engineer · JD extraction review",
      })
      .click();
    await page.getByRole("dialog").waitFor({ state: "visible" });
  },
  selector: "[role='dialog']",
};
