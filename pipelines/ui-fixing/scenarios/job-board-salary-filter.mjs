import base from "./job-board-no-chips.mjs";
export default {
  ...base, name: "job-board-salary-filter", viewport: { width: 1280, height: 560 },
  async prepare(page) {
    await page.getByRole("combobox", { name: /Salary/i }).click();
    await page.waitForTimeout(500);
  },
  selector: undefined,
};
