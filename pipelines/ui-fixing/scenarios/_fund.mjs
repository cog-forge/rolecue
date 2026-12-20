import { postingId, posting, bank, postingBankApi } from "./_posting-bank.mjs";
export const pid = postingId;
export const openPosting = { ...posting, status: "open", interview_slot: null, review_submitted: true, core_question_count: 3 };
export const unfunded = {
  interview_slot: null, funded: false, price_per_slot: 5, cv_approvals: 0, consumed: 0, available_to_approve: 0,
  refundable: 0, posting_status: "open", refunded: null,
};
export function fundApi(u, m, b) {
  const p = u.pathname;
  if (p === `/job-postings/${pid}`) return openPosting;
  if (p === `/job-postings/${pid}/interview-capacity`) return unfunded;
  if (p === `/job-postings/${pid}/applications`) return { items: [], pagination: { limit: 1, offset: 0, total: 0 } };
  if (p === "/wallet") return { id: "e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1", user_id: "11111111-1111-4111-8111-111111111111", balance: 853 };
  return postingBankApi(u, m, b);
}
