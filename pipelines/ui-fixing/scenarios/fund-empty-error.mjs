import { pid, fundApi } from "./_fund.mjs";
export default {
  name: "fund-empty-error", path: `/recruiter/job-postings/${pid}`, viewport: { width: 1280, height: 1000 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" }, api: fundApi,
  async prepare(page) {
    await page.getByRole("button", { name: /^Fund (&|interview)/ }).first().click();
    await page.waitForTimeout(600);
  },
  selector: "#interview-capacity",
};
