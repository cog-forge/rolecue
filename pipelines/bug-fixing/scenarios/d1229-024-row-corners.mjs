import base from "./applications-list.mjs";
export default {
  ...base,
  name: "d1229-024-row-corners",
  viewport: { width: 1280, height: 800 },
  wait: 6000,
  async prepare(page) {
    await page
      .locator("ul[aria-label^='Applications'] li")
      .nth(1)
      .locator("a")
      .hover();
    await page.waitForTimeout(500);
  },
};
