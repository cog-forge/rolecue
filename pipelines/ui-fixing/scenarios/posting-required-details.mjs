import { qbankApi } from "./_qbank.mjs";
import { listed } from "./_batch-1216.mjs";

export default {
  name: "posting-required-details",
  path: "/recruiter/job-postings/new",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/voices") return listed([]);
    if (u.pathname === "/inventory/avatars") return listed([]);
    if (u.pathname.startsWith("/recruiter/question-bank")) return qbankApi(u, m, b);
  },
  async prepare(page) {
    await page.locator("#posting-location").scrollIntoViewIfNeeded();
  },
  selector: "section:has(#posting-location)",
};
