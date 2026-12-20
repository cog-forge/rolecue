import { apiFor, bankOf, done, postingId } from "./_d1220.mjs";
const bank = bankOf(Array.from({ length: 20 }, (_, i) => done(i + 1)));
// Review & submit: no clear heading, a long intro paragraph and a cramped layout.
export default {
  name: "review-submit-popup",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1000 },
  api: apiFor(() => bank, (u) => {
    if (u.pathname.endsWith("/evaluation-weights")) return undefined;
    return undefined;
  }),
  async prepare(page) {
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(1200);
  },
  selector: "[role=dialog]",
};
