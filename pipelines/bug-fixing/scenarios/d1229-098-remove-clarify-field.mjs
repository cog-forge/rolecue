// Question Bank Detail: removes the "Clarify for candidates" card.
import { qbankApi, item } from "./_qbank.mjs";

const QUESTION_ID = "11111111-1111-4111-8111-111111111111";

export default {
  name: "d1229-098-remove-clarify-field",
  path: "/recruiter/question-bank/QB-1",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (
      u.pathname === "/recruiter/question-bank/QB-1" ||
      u.pathname === `/recruiter/question-bank/${QUESTION_ID}`
    ) {
      return item(1, { id: QUESTION_ID, key: "QB-1" });
    }
    if (u.pathname.endsWith("/events")) return { events: [] };
    if (u.pathname.endsWith("/versions")) return { versions: [] };
    if (u.pathname.endsWith("/performance"))
      return { times_asked: 0, postings: 0, avg_score: null, skip_rate: null };
    if (u.pathname.endsWith("/links")) return { links: [] };
    return qbankApi(u, m, b);
  },
};
