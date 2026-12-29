import { postingBankApi, postingId } from "./_posting-bank.mjs";
// Review grading dialog: the required reference answer had no marker (users missed it and got "needs configuration").
export default {
  name: "grading-required-star",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1000 },
  api: postingBankApi,
  async prepare(page) {
    await page.getByRole("button", { name: "Review grading for question 1" }).click();
    await page.getByLabel("Reference answer").waitFor();
    await page.waitForTimeout(700);
  },
  selector: "[role=dialog]",
};
