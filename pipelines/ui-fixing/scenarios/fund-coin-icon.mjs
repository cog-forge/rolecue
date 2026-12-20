import { pid, fundApi } from "./_fund.mjs";

export default {
  name: "fund-coin-icon",
  path: `/recruiter/job-postings/${pid}`,
  viewport: { width: 1280, height: 900 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" },
  api: fundApi,
  async prepare(page) {
    const input = page.locator("form input").first();
    await input.waitFor({ state: "visible" });
    await input.fill("10");
  },
  selector: "section:has-text('Fund interview slots')",
};
