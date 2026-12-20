import { qbankApi } from "./_qbank.mjs";
import { posting, postingId } from "./_posting-bank.mjs";
import { id, listed } from "./_batch-1216.mjs";
// Shared mocks of the fixes reported on 2026-12-20: a posting with a larger question bank and a rubric catalog.
export { postingId };
export const rubricA = id(1, "a");
export const rubricB = id(2, "b");
const metrics = ["Technical Accuracy", "Communication Clarity", "Depth of Understanding"].map((name, i) => ({ id: id(i + 1, "c"), name }));
export const rubrics = [
  { id: rubricA, name: "Explain a mechanism and justify a solution", description: "For why-and-how questions.", question_type: "concept_explanation", scope: "system", is_active: true, is_own: false, can_manage: false, locked: true, reference_count: 8, criteria_count: 3, max_points: 12, created_at: "2026-12-13T06:00:00Z", updated_at: "2026-12-13T06:00:00Z", criteria: metrics.map((m, i) => ({ id: id(i + 1, "d"), metric_id: m.id, metric_name: m.name, name: m.name, max_points: 4, scoring_guide: "0 absent; 4 complete" })) },
  { id: rubricB, name: "Compare options and choose", description: "For trade-off questions.", question_type: "comparison_choice", scope: "recruiter", is_active: true, is_own: true, can_manage: true, locked: false, reference_count: 0, criteria_count: 2, max_points: 8, created_at: "2026-12-14T06:00:00Z", updated_at: "2026-12-14T06:00:00Z", criteria: metrics.slice(0, 2).map((m, i) => ({ id: id(i + 5, "d"), metric_id: m.id, metric_name: m.name, name: m.name, max_points: 4, scoring_guide: "0 absent; 4 complete" })) },
];
export const weights = {
  configured: false, using_defaults: true, editable: true, posting_status: "pending", total: 100,
  weights: metrics.map((m, i) => ({ metric_id: m.id, name: m.name, percentage: i === 0 ? 40 : 30 })),
  coverage: null,
};
export const metricList = { items: metrics };
const topics = ["Postgres", "Jackson", "Git", "Maven", "JUnit", "Docker", "Linux", "Mockito"];
export function question(n, over = {}) {
  return {
    id: `99999999-9999-4999-8999-${String(n).padStart(12, "0")}`, content: `How do you use ${topics[n % topics.length]} in a real project? (question ${n})`, difficulty: ["easy", "medium", "hard"][n % 3],
    rubric_id: null, expected_answer: null, grading_incomplete: true, grading_issues: ["missing_rubric", "missing_expected_answer"], revision: "r" + n,
    source_bank_question_id: null, saved_in_bank: false, admin_comment: null, ...over,
  };
}
export const done = (n, rubric = rubricA) => question(n, { rubric_id: rubric, expected_answer: "A complete reference answer.", grading_incomplete: false, grading_issues: [], saved_in_bank: n % 2 === 0 });
export function bankOf(questions, over = {}) {
  const incomplete = questions.filter((q) => q.grading_incomplete).length;
  return {
    questions, grading_ready: incomplete === 0, grading_incomplete_count: incomplete, expected_answer_guidance_words: 80, max_bulk_questions: 100,
    posting_status: "pending", editable: true, max_question_length: 1000, max_bank_size: 100, generation_size: 20, target_question_count: 20,
    level_id: null, review_submitted: false, review_withdrawn_at: null, coverage: null, difficulty_gaps: [], ...over,
  };
}
export function apiFor(getBank, extra) {
  return (u, m, b) => {
    const p = u.pathname;
    const own = extra?.(u, m, b);
    if (own !== undefined) return own;
    if (p === `/job-postings/${postingId}`) return { ...posting, core_question_count: getBank().questions.length, required_avatar: { id: id(1, "e"), name: "Hạ" }, required_voice: { id: id(1, "f"), name: "Guy" } };
    if (p === `/job-postings/${postingId}/questions`) return getBank();
    if (p.startsWith(`/job-postings/${postingId}/`) && p.includes("weights")) return weights;
    if (p === "/evaluation-metrics") return metricList;
    if (p === "/rubrics") return listed(rubrics);
    if (p.startsWith("/rubrics/")) return rubrics.find((r) => p.endsWith(r.id)) ?? rubrics[0];
    if (p.startsWith("/recruiter/question-bank")) return qbankApi(u, m, b);
    return undefined;
  };
}
