import { apiFor, bankOf, question, postingId } from "./_d1220.mjs";
const bank = bankOf(Array.from({ length: 100 }, (_, i) => question(i + 1)), { target_question_count: 100 });
// 100 questions without a rubric: a 100-line warning and a 100-row group made the page unusable.
export default {
  name: "grading-many-unassigned",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1100 },
  api: apiFor(() => bank),
  async prepare(page) {
    await page.waitForTimeout(1200);
  },
  selector: "xpath=//*[@id='grading-readiness']/ancestor::div[1]/parent::*",
};
