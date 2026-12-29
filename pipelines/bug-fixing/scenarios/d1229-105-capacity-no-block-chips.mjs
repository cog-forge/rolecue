// Question Bank capacity bar: remove "+N from ... to ..." purchase chips while keeping usage summary and Buy more.
import { qbankApi } from "./_qbank.mjs";

const status = {
  questions_per_coin: 100,
  period_days: 30,
  grace_days: 14,
  purge_days: 30,
  blocks: [
    {
      coins: 2,
      questions: 200,
      starts_at: "2026-12-18T08:00:00Z",
      expires_at: "2027-01-17T08:00:00Z",
    },
  ],
  warning: null,
  archived: 0,
  purges_at: null,
};

export default {
  name: "d1229-105-capacity-no-block-chips",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 640 },
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/entitlements")
      return {
        entitlements: [
          {
            key: "qbank.max_active_questions",
            value: 700,
            usage: 25,
            source: "system",
            description: "",
            expires_at: null,
            purchased: 600,
          },
        ],
      };
    if (u.pathname === "/recruiter/question-bank/capacity") return status;
    return qbankApi(u, m, b);
  },
  selector: "section[aria-label='Question Bank usage'], main",
};
