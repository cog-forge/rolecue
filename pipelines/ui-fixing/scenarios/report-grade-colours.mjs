import { candidate, id } from "./_batch-1216.mjs";
const reportId = id(1, "b");
const graded = (n, points, max) => ({
  question_number: n, status: "graded", rubric_name: "Explain a design", difficulty: "medium", total: Math.round((points / max) * 10000) / 100, earned: points, max,
  metrics: [{ metric_id: id(1, "a"), name: "Technical Accuracy", earned: points, max, score: Math.round((points / max) * 10000) / 100 }],
  criteria: [{ criterion_id: id(n, "c"), name: "Explains the trade-off", metric_id: id(1, "a"), metric_name: "Technical Accuracy", points, max_points: max, evidence: "I will config it slow.", evidence_position: n, feedback: "Name the trade-off and give a recommendation." }],
});
const report = {
  interview_id: reportId, type: "practice", status: "completed", overall_score: 58, started_at: "2026-12-16T12:00:00Z", completed_at: "2026-12-16T12:30:00Z",
  summary: "Some answers are too vague.",
  scoring: { method: "rubric", outcome: "complete", withheld_reason: null, assigned_questions: 3, graded_questions: 3, weight_total: 100, decimals: 2 },
  breakdown: [{ metric_id: id(1, "a"), name: "Technical Accuracy", score: 58, weight: 100, question_count: 3 }],
  graded_questions: [graded(1, 3, 14), graded(2, 9, 14), graded(3, 13, 14)],
  questions: [1, 2, 3].map((n) => ({ position: n, question_number: n, kind: "core", question: `Question ${n}: how do you tune an Elasticsearch index?`, answer: "I will config it slow.", feedback: "Be specific." })),
};
export default {
  name: "report-grade-colours",
  path: `/reports/${reportId}`,
  viewport: { width: 1100, height: 900 },
  user: candidate,
  api(u) {
    if (u.pathname === `/interviews/${reportId}/report`) return report;
  },
  async prepare(page) {
    await page.getByTestId("question-grading").first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
  },
};
