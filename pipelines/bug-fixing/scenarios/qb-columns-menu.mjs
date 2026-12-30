import base from "./qb-list-no-status.mjs";
export default {
  ...base, name: "qb-columns-menu", viewport: { width: 1280, height: 700 },
  async prepare(page) {
    await page.getByRole("button", { name: /Columns/ }).click();
    await page.waitForTimeout(500);
  },
};
