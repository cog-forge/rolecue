// Question Bank Detail Activity tab: format custom field changes as human-readable diffs instead of raw JSON.
import { qbankApi } from "./_qbank.mjs";

const QUESTION_ID = "11111111-1111-4111-8111-111111111111";

export default {
  name: "d1229-154-qbank-activity-diff",
  path: "/recruiter/question-bank/QB-1",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (
      u.pathname === `/recruiter/question-bank/items/${QUESTION_ID}/events` ||
      u.pathname === "/recruiter/question-bank/items/QB-1/events" ||
      u.pathname.endsWith("/events")
    ) {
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
    return qbankApi(u, m, b);
  },
  selector: 'ol[aria-label="Activity"], main',
};
