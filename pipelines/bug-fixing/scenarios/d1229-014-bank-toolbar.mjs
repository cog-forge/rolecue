// The action card above a posting's questions: buttons and question count on one row.
import { bank, postingBankApi, postingId } from "./_posting-bank.mjs";
export default {
  name: "d1229-014-bank-toolbar",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 900 },
  wait: 6000,
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}/questions`)
      return { ...bank, target_question_count: 10 };
    return postingBankApi(u, m, b);
  },
  selector:
    "xpath=//*[@id='pool-target-inline']/ancestor::div[contains(@class,'shadow-card')][1]",
};
