import base from "./rubric-library-recruiter.mjs";
// Rubric details: every card and criterion had the same grey, hard to scan.
export default {
  ...base,
  name: "rubric-details-colours",
  viewport: { width: 1280, height: 1500 },
  async prepare(page) {
    await page.getByRole("button", { name: /more actions/i }).first().click();
    await page.getByRole("menuitem", { name: /^View$/ }).click();
    await page.waitForTimeout(1800);
  },
  selector: "main",
};
