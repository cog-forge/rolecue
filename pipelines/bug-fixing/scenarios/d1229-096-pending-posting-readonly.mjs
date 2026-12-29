// Job posting Overview (pending): read-only view after "Save and set up questions", no Save changes / Cancel bar.
import { postingBankApi, postingId, posting } from "./_posting-bank.mjs";
import { listed } from "./_batch-1216.mjs";

export default {
  name: "d1229-096-pending-posting-readonly",
  path: `/recruiter/job-postings/${postingId}`,
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}`)
      return { ...posting, core_question_count: 0 };
    if (u.pathname === "/voices") return listed([]);
    if (u.pathname === "/inventory/avatars") return listed([]);
    return postingBankApi(u, m, b);
  },
  selector: "main",
};
