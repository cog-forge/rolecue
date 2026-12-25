import { qbankApi } from "./_qbank.mjs";
// Shared mock of a pending posting with an interview-question bank (the Questions tab).
export const postingId = "33333333-3333-4333-8333-333333333333";
const q = (n, content, over = {}) => ({
  id: `99999999-9999-4999-8999-${String(n).padStart(12, "0")}`, content, difficulty: "medium", rubric_id: null, expected_answer: null,
  grading_incomplete: true, grading_issues: ["missing_rubric", "missing_expected_answer"], revision: "r" + n,
  source_bank_question_id: null, saved_in_bank: false, admin_comment: null, ...over,
});
export const questions = [
  q(1, "Describe a situation where infrastructure changes mattered. What did you measure and change?"),
  q(2, "How do you design idempotent webhook handlers for third-party payment providers?", { grading_incomplete: false, grading_issues: [], rubric_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", expected_answer: "Use an idempotency key and store the result.", saved_in_bank: true }),
  q(3, "How do you ensure deterministic pagination when rows are being inserted or updated?", { grading_incomplete: true, grading_issues: ["missing_expected_answer"], rubric_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }),
];
export const posting = {
  id: postingId, title: "Backend Engineer", status: "pending", reject_reason: null, raw_text: "We build Go services on PostgreSQL. ".repeat(6),
  has_document: false, seniority_level: "senior", requirements: [{ name: "Go", target: "programming_language", type: "required" }],
  location: "Hanoi", employment_type: null, salary_min: null, salary_max: null, salary_currency: "USD", interview_duration: 45, interview_slot: null,
  required_avatar: null, required_voice: null, core_question_count: 3, refinement_note: "", review_submitted: false,
  created_at: "2026-12-12T08:00:00Z", updated_at: "2026-12-12T08:00:00Z", target_question_count: 20,
};
export const bank = {
  questions, grading_ready: false, grading_incomplete_count: 2, expected_answer_guidance_words: 80, max_bulk_questions: 100,
  posting_status: "pending", editable: true, max_question_length: 1000, max_bank_size: 100, generation_size: 20,
  target_question_count: 20, level_id: null, review_submitted: false, review_withdrawn_at: null, coverage: null, difficulty_gaps: [],
};
export function postingBankApi(u, m, b) {
  const p = u.pathname;
  if (p === `/job-postings/${postingId}`) return posting;
  if (p === `/job-postings/${postingId}/questions`) return bank;
  if (p.startsWith("/recruiter/question-bank")) return qbankApi(u, m, b);
  if (p === "/rubrics" || p.startsWith("/rubrics")) return { items: [], pagination: { limit: 100, offset: 0, total: 0 } };
  return undefined;
}
