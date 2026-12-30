// Interviewer model and Interviewer voice comboboxes: no hover scale-up effect.
import base from "./posting-voice-label.mjs";

export default {
  ...base,
  name: "d1229-100-interviewer-select-no-scale",
  viewport: { width: 1280, height: 900 },
  async prepare(page) {
    const voice = page.locator("#posting-voice");
    await voice.scrollIntoViewIfNeeded();
    await voice.hover();
    await page.waitForTimeout(300);
  },
  selector: "section:has(#posting-voice)",
};
