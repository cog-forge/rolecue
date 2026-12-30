import { apiFor, bankOf, done, postingId } from "./_d1220.mjs";
const bank = bankOf(Array.from({ length: 18 }, (_, i) => done(i + 1)), { target_question_count: 20 });
// 18 of 20 target questions: submitting must ask "are you sure" before sending the posting to review.
export default {
  name: "submit-short-confirm",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1000 },
  api: apiFor(() => bank),
  async prepare(page) {
    await page.getByRole("button", { name: "Submit for approval" }).click();
    const review = page.getByRole("dialog", { name: "Review & submit" });
    await review.waitFor();
    const confirm = review.getByRole("button", { name: "Submit for approval" });
    await page.waitForFunction(() => !document.querySelector("[role=dialog] button[disabled]"), null, { timeout: 8000 }).catch(() => {});
    await confirm.click();
    await page.waitForTimeout(900);
  },
};
