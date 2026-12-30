// Question popup: larger question title (text-2xl) and no Copy link button in the header.
import { qbankApi, item } from "./_qbank.mjs";

const q = item(48, {
  content:
    "How do you design idempotent webhook handlers for third-party payment providers that retry deliveries out of order?",
  expected_answer:
    "Store each event ID with a unique constraint and process inside a transaction.",
  status: "ready",
});

export default {
  name: "d1229-091-question-popup-header",
  path: "/recruiter/question-bank?peek=QB-48",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/QB-48") return q;
    if (u.pathname === "/recruiter/question-bank/custom-fields")
      return { fields: [] };
    if (u.pathname === "/rubrics")
      return { items: [], pagination: { limit: 100, offset: 0, total: 0 } };
    return qbankApi(u, m, b);
  },
  async prepare(page) {
    await page.waitForSelector("[role='dialog'] header", { timeout: 10000 });
    await page.waitForTimeout(300);
  },
  selector: "[role='dialog'] header",
};
