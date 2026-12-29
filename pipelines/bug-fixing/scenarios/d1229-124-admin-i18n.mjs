// Admin AI Costs page rendered with NEXT_LOCALE=vi shows translated Vietnamese labels after the i18n fix.
import base from "./admin-ai-costs.mjs";

export default {
  ...base,
  name: "d1229-124-admin-i18n",
  viewport: { width: 1280, height: 1000 },
  wait: 4000,
  async prepare(page) {
    await page.evaluate(() => {
      document.cookie = "NEXT_LOCALE=vi; path=/";
    });
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(2500);
  },
  selector: "main",
};
