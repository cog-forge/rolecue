// Shared Select: the microphone list opens below its box (popper) instead of covering it (item-aligned).
import { preflight } from "./_preflight.mjs";

export default {
  ...preflight("d1229-119-select-popper", {
    height: 900,
    async prepare(page) {
      const box = page.getByRole("combobox").first();
      await box.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await box.click();
      await page.getByRole("listbox").waitFor({ state: "visible" });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(200);
    },
  }),
};
