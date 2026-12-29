// Location combobox (and other role=combobox buttons): no hover scale-up effect.
import base from "./posting-voice-label.mjs";

export default {
  ...base,
  name: "d1229-093-combobox-no-hover-scale",
  viewport: { width: 1280, height: 900 },
  async prepare(page) {
    const field = page.getByRole("combobox", { name: /Location/i });
    await field.scrollIntoViewIfNeeded();
    await field.hover();
    await page.waitForTimeout(300);
  },
  selector: "section:has([role='combobox'])",
};
