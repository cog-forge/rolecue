import { bank, postingBankApi, postingId } from "./_posting-bank.mjs";
export default {
  name: "withdrawn-notice",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}/questions`)
      return {
        ...bank,
        review_withdrawn_at: "2026-12-16T12:00:00Z",
        difficulty_gaps: [{ metric_id: "bbbbbbbb-bbbb-4bbb-8bbb-000000000001", metric_name: "Technical Accuracy", missing: ["easy", "hard"] }],
      };
    return postingBankApi(u, m, b);
  },
  async prepare(page) {
    await page.locator("h2", { hasText: "Submission withdrawn" }).scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(500);
  },
};
