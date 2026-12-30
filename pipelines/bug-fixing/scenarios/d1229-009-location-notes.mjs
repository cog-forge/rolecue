// The Location list of a new Job Posting, without the "includes ..." notes.
import base from "./posting-voice-label.mjs";
export default {
  ...base,
  name: "d1229-009-location-notes",
  viewport: { width: 1000, height: 900 },
  wait: 6000,
  async prepare(page) {
    const field = page.getByRole("combobox", { name: /Location/ });
    await field.scrollIntoViewIfNeeded();
    await field.click();
    await page.waitForTimeout(800);
  },
};
