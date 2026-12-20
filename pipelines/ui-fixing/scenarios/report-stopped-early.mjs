import { candidate, id } from "./_batch-1216.mjs";
const reportId = id(2, "b");
const zero = (n, status) => ({ question_number: n, status, rubric_name: "Explain a design", difficulty: "medium", total: 0, earned: 0, max: 14, counted_as_zero: true, metrics: [], criteria: [] });
const report = {
  interview_id: reportId, type: "practice", status: "completed", overall_score: 0, started_at: "2026-12-20T13:24:00Z", completed_at: "2026-12-20T13:26:00Z", end_reason: "stopped_early", question_count: 5, summary: null,
  scoring: { method: "rubric", outcome: "complete", withheld_reason: null, assigned_questions: 5, graded_questions: 5, weight_total: 100, decimals: 2 },
  breakdown: [{ metric_id: id(1, "a"), name: "Technical Accuracy", score: 0, weight: 100, question_count: 5 }],
  graded_questions: [zero(1, "skipped"), zero(2, "skipped"), zero(3, "skipped"), zero(4, "not_answered"), zero(5, "not_answered")],
  questions: [1, 2, 3].map((n) => ({ position: n, question_number: n, kind: "core", question: `Question ${n}: what are interfaces in Go?`, answer: null, skipped: true, feedback: null })),
};
export default {
  name: "report-stopped-early", path: `/reports/${reportId}`, viewport: { width: 1100, height: 1300 }, user: candidate,
  api(u) { if (u.pathname === `/interviews/${reportId}/report`) return report; },
};
