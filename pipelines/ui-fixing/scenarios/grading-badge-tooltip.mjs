import { apiFor, bankOf, done, question, postingId } from "./_d1220.mjs";
const bank = bankOf([question(1), question(2), done(3)]);
// "Needs configuration  Choose a rubric": the reason now sits in a tooltip on the badge.
export default {
  name: "grading-badge-tooltip",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 900 },
  api: apiFor(() => bank),
  async prepare(page) {
    await page.getByText("Needs configuration").first().hover();
    await page.waitForTimeout(900);
  },
  selector: "xpath=(//section[starts-with(@aria-labelledby,'rubric-group-')])[1]",
};
