import { apiFor, bankOf, question, postingId } from "./_d1220.mjs";
const bank = bankOf([question(1), question(2)]);
// "Review the expected answer": a tall amber block with a title, a paragraph and a checkbox; now one slim line.
export default {
  name: "grading-review-block",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1100 },
  api: apiFor(() => bank),
  async prepare(page) {
    await page.getByRole("button", { name: "Review grading for question 1" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reference answer").fill("Use an idempotency key and store the first result.");
    await dialog.getByRole("combobox").first().click();
    await page.getByRole("option", { name: /Compare options and choose/ }).click();
    await page.waitForTimeout(900);
  },
  selector: "[role=dialog]",
};
