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
    if (u.pathname === `/job-postings/${postingId}/interview-capacity`)
      return {
        interview_slot: null,
        funded: false,
        price_per_slot: 5,
        cv_approvals: 0,
        consumed: 0,
        available_to_approve: 0,
        refundable: 0,
        posting_status: "pending",
        refunded: null,
      };
    if (u.pathname === `/job-postings/${postingId}/applications`)
      return { items: [], pagination: { limit: 1, offset: 0, total: 0 } };
    if (u.pathname === "/voices") return listed([]);
    if (u.pathname === "/inventory/avatars") return listed([]);
    return postingBankApi(u, m, b);
  },
  selector: "main",
};
