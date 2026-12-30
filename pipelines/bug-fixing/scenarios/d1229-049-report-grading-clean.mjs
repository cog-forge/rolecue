// Report question Grading disclosure: clean criterion list with name, points and explanation only (no per-question metrics formula, Evidence quote or Why prefix).
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const reportId = id(49, "b");
const metricProblem = id(1, "a");
const metricTech = id(2, "a");

const report = {
  interview_id: reportId,
  type: "practice",
  status: "completed",
  overall_score: 52,
  started_at: "2026-12-28T09:00:00Z",
  completed_at: "2026-12-28T09:25:00Z",
  end_reason: "completed",
  summary:
    "Reproducing the issue is a solid first step; add a concrete hypothesis and verification plan.",
  scoring: {
    method: "rubric",
    outcome: "complete",
    withheld_reason: null,
    assigned_questions: 1,
    graded_questions: 1,
    weight_total: 100,
    decimals: 2,
  },
  breakdown: [
    {
      metric_id: metricProblem,
      name: "Problem-Solving & Approach",
      score: 50,
      weight: 50,
      question_count: 1,
    },
    {
      metric_id: metricTech,
      name: "Technical Accuracy",
      score: 54,
      weight: 50,
      question_count: 1,
    },
  ],
  graded_questions: [
    {
      question_number: 1,
      status: "graded",
      rubric_name: "Diagnose and resolve a scenario",
      difficulty: "medium",
      total: 50,
      earned: 6,
      max: 12,
      metrics: [
        {
          metric_id: metricProblem,
          name: "Problem-Solving & Approach",
          earned: 3,
          max: 6,
          score: 50,
        },
        {
          metric_id: metricTech,
          name: "Technical Accuracy",
          earned: 3,
          max: 6,
          score: 50,
        },
      ],
      criteria: [
        {
          criterion_id: id(1, "c"),
          name: "Follows a structured diagnosis",
          metric_id: metricProblem,
          metric_name: "Problem-Solving & Approach",
          points: 2,
          max_points: 4,
          evidence:
            "I would reproduce the issue in a small example before choosing an approach.",
          evidence_position: 1,
          feedback:
            "You start by reproducing the issue, but give no next steps to narrow down the cause.",
        },
        {
          criterion_id: id(2, "c"),
          name: "Identifies a correct cause and fix",
          metric_id: metricTech,
          metric_name: "Technical Accuracy",
          points: 2,
          max_points: 3,
          evidence:
            "I would reproduce the issue in a small example before choosing an approach.",
          evidence_position: 1,
          feedback:
            "Reproducing is a sound start, but you name no likely cause and no fix.",
        },
        {
          criterion_id: id(3, "c"),
          name: "Considers side effects and prevention",
          metric_id: metricTech,
          metric_name: "Technical Accuracy",
          points: 1,
          max_points: 2,
          evidence:
            "I would reproduce the issue in a small example before choosing an approach.",
          evidence_position: 1,
          feedback:
            "You do not say how to check side effects or stop it happening again.",
        },
        {
          criterion_id: id(4, "c"),
          name: "Explains the steps clearly and in order",
          metric_id: metricProblem,
          metric_name: "Problem-Solving & Approach",
          points: 0,
          max_points: 1,
          evidence: "",
          evidence_position: null,
          feedback:
            "The answer is a single action, so there are no ordered steps.",
        },
        {
          criterion_id: id(5, "c"),
          name: "Works on the scenario that was described",
          metric_id: metricProblem,
          metric_name: "Problem-Solving & Approach",
          points: 1,
          max_points: 2,
          evidence:
            "I would reproduce the issue in a small example before choosing an approach.",
          evidence_position: 1,
          feedback:
            "The approach is generic and not tied to the scenario asked.",
        },
      ],
    },
  ],
  questions: [
    {
      position: 1,
      question_number: 1,
      kind: "core",
      question:
        "A cache invalidation bug causes stale reads under load. How would you diagnose and fix it?",
      answer:
        "I would reproduce the issue in a small example before choosing an approach.",
      feedback: null,
    },
  ],
};

export default {
  name: "d1229-049-report-grading-clean",
  path: `/reports/${reportId}`,
  viewport: { width: 1100, height: 900 },
  user: candidate,
  api(url) {
    if (url.pathname === `/interviews/${reportId}/report`) return report;
  },
  async prepare(page) {
    const grading = page.getByTestId("question-grading").first();
    await grading.locator("summary").click();
    await grading.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
  },
  selector: "[data-testid='question-grading']",
};
