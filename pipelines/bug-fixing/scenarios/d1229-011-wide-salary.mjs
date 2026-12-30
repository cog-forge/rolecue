// A salary range more than three times its minimum no longer draws a warning.
import base from "./posting-voice-label.mjs";
export default {
  ...base,
  name: "d1229-011-wide-salary",
  viewport: { width: 1000, height: 900 },
  wait: 6000,
  async prepare(page) {
    await page.getByLabel("Minimum salary").fill("500");
    await page.getByLabel("Maximum salary").fill("5000");
    await page.getByLabel("Maximum salary").blur();
    await page
      .getByLabel("Maximum salary")
      .evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(800);
  },
  selector: undefined,
};
