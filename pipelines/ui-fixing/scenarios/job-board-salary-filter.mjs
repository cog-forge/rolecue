import base from "./job-board-no-chips.mjs";
export default {
  ...base, name: "job-board-salary-filter", viewport: { width: 1280, height: 560 },
  // An amount is only offered in a chosen currency.
  path: "/jobs?salaryCurrency=VND",
  async prepare(page) {
    await page.getByRole("combobox", { name: "Salary", exact: true }).click();
    await page.waitForTimeout(500);
  },
  selector: undefined,
};
