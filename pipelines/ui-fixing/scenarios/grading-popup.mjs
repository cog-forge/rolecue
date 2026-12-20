import { apiFor, bankOf, done, question, postingId } from "./_d1220.mjs";
const bank = bankOf([question(1), done(2), done(3)]);
// Review grading popup: five hint paragraphs, a "Change rubric" button and a sprawling difficulty row.
export default {
  name: "grading-popup",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1300 },
  api: apiFor(() => bank),
  async prepare(page) {
    await page.getByRole("button", { name: "Review grading for question 2" }).click();
    await page.getByLabel("Reference answer").waitFor();
    await page.waitForTimeout(900);
  },
  selector: "[role=dialog]",
};
