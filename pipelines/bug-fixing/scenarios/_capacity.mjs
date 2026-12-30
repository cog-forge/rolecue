// The "Buy Question Bank capacity" dialog, opened from the question bank.
import { wallet } from "./_batch-1216.mjs";
import { qbankApi } from "./_qbank.mjs";

export function capacityDialog({
  blocks = [],
  limit = 100,
  usage = 40,
  extra = {},
} = {}) {
  const status = {
    questions_per_coin: 100,
    period_days: 30,
    grace_days: 14,
    purge_days: 30,
    blocks,
    warning: null,
    archived: 0,
    purges_at: null,
  };
  return {
    path: "/recruiter/question-bank",
    viewport: { width: 900, height: 900 },
    api(u, m, b) {
      if (u.pathname === "/recruiter/question-bank/entitlements")
        return {
          entitlements: [
            {
              key: "qbank.max_active_questions",
              value: limit,
              usage,
              source: "system",
              description: "",
              expires_at: null,
              purchased: 0,
            },
          ],
        };
      if (u.pathname === "/recruiter/question-bank/capacity") return status;
      if (u.pathname === "/wallet") return wallet;
      return qbankApi(u, m, b);
    },
    wait: 6000,
    async prepare(page) {
      await page
        .getByRole("button", { name: /^Buy (more|again)$/ })
        .first()
        .click();
      await page.getByRole("dialog").waitFor();
    },
    selector: "[role=dialog]",
    ...extra,
  };
}
