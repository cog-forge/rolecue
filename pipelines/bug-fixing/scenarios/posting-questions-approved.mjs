import { pid, openPosting, fundApi } from "./_fund.mjs";
import { bank, questions } from "./_posting-bank.mjs";
const ready = questions.map((q) => ({ ...q, grading_incomplete: false, grading_issues: [], rubric_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", expected_answer: "x", saved_in_bank: false }));
export default {
  name: "posting-questions-approved", path: `/recruiter/job-postings/${pid}/questions`, viewport: { width: 1280, height: 1000 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" },
  api(u, m, b) {
    if (u.pathname === `/job-postings/${pid}/questions`)
      return { ...bank, questions: ready, editable: false, posting_status: "open", grading_ready: true, grading_incomplete_count: 0, review_submitted: true };
    return fundApi(u, m, b);
  },
};
