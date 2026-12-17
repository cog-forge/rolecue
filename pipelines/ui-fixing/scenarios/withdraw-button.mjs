import { bank, posting, postingBankApi, postingId } from "./_posting-bank.mjs";
export default {
  name: "withdraw-button",
  path: `/recruiter/job-postings/${postingId}`,
  viewport: { width: 1280, height: 700 },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}`) return { ...posting, review_submitted: true };
    if (u.pathname === `/job-postings/${postingId}/questions`)
      return { ...bank, grading_ready: true, grading_incomplete_count: 0, review_submitted: true };
    if (u.pathname.includes("/applications")) return { items: [], pagination: { limit: 20, offset: 0, total: 0 } };
    if (u.pathname === `/job-postings/${postingId}/interview-capacity`)
      return { interview_slot: null, funded: false, price_per_slot: 5, cv_approvals: 0, consumed: 0, available_to_approve: 0, refundable: 0, posting_status: "pending", refunded: null };
    return postingBankApi(u, m, b);
  },
};
