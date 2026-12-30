// 1 question of a target of 11: the Questions step is not done yet.
import { posting, postingId } from "./_posting-bank.mjs";
const draft = { ...posting, review_submitted: false, core_question_count: 1, target_question_count: 11, grading_ready: true, coverage_blocked: false };
export default {
  name: "posting-stepbar-target",
  path: `/recruiter/job-postings/${postingId}`,
  viewport: { width: 1280, height: 520 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" },
  api: (u) => (u.pathname === `/job-postings/${postingId}` ? draft : u.pathname === "/wallet" ? { balance: 100 } : undefined),
  wait: 5000,
};
