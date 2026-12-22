import { pid, fundApi } from "./_fund.mjs";
export default {
  name: "fund-total-coin", path: `/recruiter/job-postings/${pid}`, viewport: { width: 1280, height: 1000 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" }, api: fundApi,
  async prepare(page) {
    await page.getByLabel("Interview slots to fund").fill("10");
    await page.waitForTimeout(400);
  },
  selector: "form[aria-label]",
};
