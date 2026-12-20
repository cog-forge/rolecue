import { apiFor, bankOf, done, postingId } from "./_d1220.mjs";
const bank = bankOf(Array.from({ length: 30 }, (_, i) => done(i + 1)));
// The Questions tab showed two floating back-to-top buttons; one with only the up arrow is enough.
export default {
  name: "qb-one-back-to-top",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 900 },
  api: apiFor(() => bank),
  async prepare(page) {
    await page.waitForTimeout(800);
    await page.evaluate(() => window.scrollTo(0, 1800));
    await page.waitForTimeout(900);
  },
};
