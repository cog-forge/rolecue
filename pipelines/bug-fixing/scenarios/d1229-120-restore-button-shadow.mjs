// An archived question's Restore button is green with no blue 3D edge under it.
import { user, pageApi as basePageApi } from "./_qbpage.mjs";
import { item } from "./_qbank.mjs";

const archived = item(27, {
  content: "Explain how closures capture variables in Go.",
  expected_answer: "They capture by reference.",
  status: "archived",
  archived_at: "2026-12-20T10:00:00Z",
  archive_reason: "outdated",
});

export default {
  name: "d1229-120-restore-button-shadow",
  path: "/recruiter/question-bank/QB-27",
  viewport: { width: 1100, height: 600 },
  user,
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/QB-27") return archived;
    return basePageApi(u, m, b);
  },
  selector: "main",
};
