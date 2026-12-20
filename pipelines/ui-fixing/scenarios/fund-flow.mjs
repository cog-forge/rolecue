import { pid, openPosting, unfunded, fundApi } from "./_fund.mjs";
let funded = false;
const fundedState = { ...unfunded, interview_slot: 5, funded: true };
export default {
  name: "fund-flow", path: `/recruiter/job-postings/${pid}`, viewport: { width: 1280, height: 1000 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${pid}/interview-capacity` && m === "POST") {
      console.log("POST interview-capacity body:", JSON.stringify(b));
      funded = true;
      return fundedState;
    }
    if (funded && u.pathname === `/job-postings/${pid}/interview-capacity`) return fundedState;
    if (funded && u.pathname === `/job-postings/${pid}`) return { ...openPosting, interview_slot: 5 };
    return fundApi(u, m, b);
  },
  async prepare(page) {
    await page.getByLabel("Interview slots to fund").fill("5");
    await page.getByRole("button", { name: /^Fund (&|interview)/ }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    console.log("dialog:", (await dialog.innerText()).replace(/\s+/g, " ").slice(0, 160));
    await dialog.getByRole("button", { name: "Confirm & fund" }).click();
    await page.waitForTimeout(1500);
    console.log("banner still visible:", await page.getByText("Approved, so the posting can no longer be edited").count());
    
  },
};
