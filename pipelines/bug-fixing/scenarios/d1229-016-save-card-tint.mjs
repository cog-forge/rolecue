// The Save Questions to Bank dialog with a fully classified question.
import {
  bank,
  posting,
  postingBankApi,
  postingId,
  questions,
} from "./_posting-bank.mjs";
const item = {
  core_question_id: questions[1].id,
  content: questions[1].content,
  rubric_id: null,
  rubric_name: null,
  expected_answer: "Use an idempotency key and store the result.",
  level_id: null,
  difficulty: "medium",
  question_type: "practical",
  topic_id: "cccccccc-cccc-4ccc-8ccc-000000000001",
  topic_name: "Backend",
  topic_path: "Backend",
  status: "new",
  tags: ["webhooks"],
};
const preview = {
  items: [item],
  summary: {
    active_count: 48,
    archived_count: 0,
    needs_attention_count: 0,
    max_capacity: 100,
  },
  topics: [],
};
export default {
  name: "d1229-016-save-card-tint",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1100, height: 850 },
  wait: 6000,
  api(u, m, b) {
    if (u.pathname.includes("bulk-save")) return preview;
    if (u.pathname === `/job-postings/${postingId}/questions`)
      return {
        ...bank,
        questions: [{ ...questions[1], saved_in_bank: false }],
      };
    return postingBankApi(u, m, b);
  },
  async prepare(page) {
    await page
      .getByRole("button", { name: "Save to Question Bank" })
      .first()
      .click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(1500);
  },
};
