// Question Bank Detail Activity tab: format custom field changes as human-readable diffs instead of raw JSON.
import { qbankApi, item } from "./_qbank.mjs";

const QUESTION_ID = "11111111-1111-4111-8111-111111111111";

export default {
  name: "d1229-154-qbank-activity-diff",
  path: "/recruiter/question-bank/QB-1",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (
      u.pathname === "/recruiter/question-bank/QB-1" ||
      u.pathname === `/recruiter/question-bank/${QUESTION_ID}`
    ) {
      return item(1, { id: QUESTION_ID, key: "QB-1" });
    }
    if (u.pathname.endsWith("/events")) {
      return {
        events: [
          {
            id: "evt-1",
            question_id: QUESTION_ID,
            type: "field_changed",
            field: "custom_fields",
            old_value: {
              interviewer_note: "Ask for a concrete example first.",
              reference: "https://roadmap.sh/backend",
              reviewed_on: "2026-12-01",
              skills: ["communication"],
              verified: true,
              weight: 1,
            },
            new_value: {
              interviewer_note: "Ask for a concrete example first.",
              reference: "https://roadmap.sh/backend",
              skills: ["communication"],
              verified: true,
              weight: 1,
            },
            created_at: "2026-12-28T13:51:00Z",
          },
          {
            id: "evt-2",
            question_id: QUESTION_ID,
            type: "created",
            field: null,
            old_value: null,
            new_value: null,
            created_at: "2026-12-28T09:29:00Z",
          },
        ],
      };
    }
    if (u.pathname.endsWith("/versions")) return { versions: [] };
    if (u.pathname.endsWith("/performance"))
      return { times_asked: 0, postings: 0, avg_score: null, skip_rate: null };
    if (u.pathname.endsWith("/links")) return { links: [] };
    return qbankApi(u, m, b);
  },
  async prepare(page) {
    const tab = page.getByRole("tab", { name: /activity/i }).first();
    if (await tab.isVisible().catch(() => false)) {
      await tab.click();
      await page.waitForTimeout(500);
    }
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(300);
  },
  selector: '[role="tabpanel"]',
};
