// Job Board salary filter: compact popover with USD/VND toggle, minimum-salary slider, and Reset/Apply buttons.
import base from "./job-board-no-chips.mjs";

export default {
  ...base,
  name: "d1229-061-salary-slider",
  path: "/jobs?salaryCurrency=USD&minSalary=2000",
  viewport: { width: 1280, height: 760 },
  async prepare(page) {
    await page.getByRole("button", { name: /^Salary:/ }).click();
    await page
      .locator("[data-slot='popover-content']")
      .waitFor({ state: "visible" });
  },
  selector: "[data-slot='popover-content']",
};
