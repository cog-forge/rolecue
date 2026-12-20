import base from "./posting-voice-label.mjs";
// Required fields: a red * instead of the word "(required)".
export default {
  ...base,
  name: "posting-required-star",
  viewport: { width: 1280, height: 1000 },
  async prepare(page) {
    await page.waitForTimeout(800);
  },
  selector: "xpath=//*[@id='posting-title']/ancestor::section[1]",
};
