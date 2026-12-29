// Job Posting / Questions tab (0 questions): remove "Adding or importing the first question locks..." notice.
import { postingBankApi, postingId, posting, bank } from "./_posting-bank.mjs";

export default {
  name: "d1229-095-no-pending-lock-notice",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}`)
      return { ...posting, core_question_count: 0 };
    if (u.pathname === `/job-postings/${postingId}/questions`)
      return {
        ...bank,
        questions: [],
        grading_incomplete_count: 0,
      };
    return postingBankApi(u, m, b);
  },
  selector: "main",
};
