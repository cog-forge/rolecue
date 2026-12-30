import base from "./qb-list-no-status.mjs";
export default {
  ...base, name: "qb-filter-no-status", viewport: { width: 1280, height: 700 },
  async prepare(page) {
    await page.getByRole("button", { name: /Filter/ }).first().click();
    await page.getByRole("button", { name: /Add field/ }).click();
    await page.waitForTimeout(1200);
  },
};
