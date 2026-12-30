// Question Bank Settings delete confirmation: destructive button no longer shows primary blue bottom shadow.
import { qbankApi } from "./_qbank.mjs";

const customField = {
  id: "cf-1",
  key: "legacy_tag",
  name: "Legacy tag",
  type: "text",
  options: [],
  required: false,
  usage: 2,
};

export default {
  name: "d1229-108-delete-button-no-blue-shadow",
  path: "/recruiter/question-bank/settings?tab=fields",
  viewport: { width: 1280, height: 900 },
  dark: true,
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/custom-fields")
      return { fields: [customField] };
    return qbankApi(u, m, b);
  },
  async prepare(page) {
    await page
      .getByRole("button", { name: /^Delete$/i })
      .first()
      .click();
    await page.waitForSelector("[role='dialog']", { timeout: 5000 });
    await page.waitForTimeout(1500);
  },
  selector: "[role='dialog']",
};
