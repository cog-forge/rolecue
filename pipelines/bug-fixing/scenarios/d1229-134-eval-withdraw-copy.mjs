// Evaluation Criteria: when saving weights on an in-review posting, the confirmation dialog explains the posting stays in review unless metric coverage breaks.
import { postingBankApi, postingId, posting } from "./_posting-bank.mjs";
import { id } from "./_batch-1216.mjs";

const m1 = id(1, "a");
const m2 = id(2, "a");
const metrics = [
  { id: m1, name: "Technical Accuracy" },
  { id: m2, name: "Problem-Solving & Approach" },
];

export default {
  name: "d1229-134-eval-withdraw-copy",
  path: `/recruiter/job-postings/${postingId}/evaluation`,
  viewport: { width: 1280, height: 850 },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}`)
      return { ...posting, review_submitted: true };
    if (u.pathname === "/evaluation-metrics") return { items: metrics };
    if (u.pathname === `/job-postings/${postingId}/evaluation-weights`)
      return {
        configured: true,
        using_defaults: false,
        editable: true,
        posting_status: "pending",
        total: 100,
        weights: [
          { metric_id: m1, name: "Technical Accuracy", percentage: 60 },
          { metric_id: m2, name: "Problem-Solving & Approach", percentage: 40 },
        ],
        coverage: {
          passes: true,
          assessed: true,
          covered: 2,
          total: 2,
          question_limit: 20,
          missing_metrics: [],
          exceeds_limit: false,
          min_questions: 2,
        },
      };
    return postingBankApi(u, m, b);
  },
  async prepare(page) {
    const inputs = page.locator("input[type='number']");
    await inputs.nth(0).fill("55");
    await inputs.nth(1).fill("45");
    await page
      .getByRole("button", { name: /Save weights|Save/i })
      .first()
      .click();
    await page.getByRole("dialog").waitFor({ state: "visible", timeout: 5000 });
    await page.waitForTimeout(300);
  },
  selector: "[role='dialog']",
};
