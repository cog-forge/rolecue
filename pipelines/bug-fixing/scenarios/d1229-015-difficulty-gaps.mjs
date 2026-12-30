// The Questions tab without the "Difficulty gaps" box.
import { bank, postingBankApi, postingId } from "./_posting-bank.mjs";
export default {
  name: "d1229-015-difficulty-gaps",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1100, height: 900 },
  wait: 6000,
  api(u, m, b) {
    if (u.pathname === `/job-postings/${postingId}/questions`)
      return {
        ...bank,
        target_question_count: 10,
        difficulty_gaps: [
          {
            metric_id: "bbbbbbbb-bbbb-4bbb-8bbb-000000000001",
            metric_name: "Technical depth",
            missing: ["medium", "hard"],
          },
          {
            metric_id: "bbbbbbbb-bbbb-4bbb-8bbb-000000000002",
            metric_name: "Communication",
            missing: ["hard"],
          },
        ],
      };
    return postingBankApi(u, m, b);
  },
};
