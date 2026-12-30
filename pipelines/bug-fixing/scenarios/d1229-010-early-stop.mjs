// The Early stop field: short words outside, the rule in a tooltip.
import base from "./posting-voice-label.mjs";
export default {
  ...base,
  name: "d1229-010-early-stop",
  viewport: { width: 1000, height: 900 },
  wait: 6000,
  async prepare(page) {
    await page.locator("#posting-early-stop").scrollIntoViewIfNeeded();
    const tip = page.getByRole("button", { name: "About early stop" });
    if (await tip.count()) await tip.hover();
    await page.waitForTimeout(800);
  },
  selector: undefined,
};
