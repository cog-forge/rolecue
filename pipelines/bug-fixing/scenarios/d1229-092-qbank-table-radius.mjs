// Recruiter Question Bank Library: tighter corner radius (rounded-lg) on the questions table container.
import { qbankApi } from "./_qbank.mjs";

export default {
  name: "d1229-092-qbank-table-radius",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b),
  // Only the top-left corner, enlarged, so the radius can be seen.
  async prepare(page) {
    await page.addStyleTag({
      content:
        "div.overflow-x-auto:has(table){width:260px !important;max-height:110px;overflow:hidden !important;zoom:3}",
    });
    await page.waitForTimeout(500);
  },
  selector: "div.overflow-x-auto:has(table)",
};
