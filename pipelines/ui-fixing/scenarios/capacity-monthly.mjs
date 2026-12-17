import { qbankApi } from "./_qbank.mjs";
// The same account: capacity bought once, now expired, with the bank over its limit.
const status = {
  questions_per_coin: 100, period_days: 30, grace_days: 14, purge_days: 30,
  blocks: [{ coins: 1, questions: 100, starts_at: "2026-12-10T08:00:00Z", expires_at: "2027-01-09T08:00:00Z" }],
  warning: { expired_at: "2026-12-09T08:00:00Z", archives_at: "2026-12-23T08:00:00Z", questions: 40 },
  archived: 0, purges_at: null,
};
export default {
  name: "capacity-monthly",
  path: "/recruiter/question-bank",
  viewport: { width: 1280, height: 640 },
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/entitlements")
      return { entitlements: [{ key: "qbank.max_active_questions", value: 200, usage: 240, source: "system", description: "", expires_at: null, purchased: 100 }] };
    if (u.pathname === "/recruiter/question-bank/capacity") return status;
    return qbankApi(u, m, b);
  },
};
