// Report question card: Feedback box removed and Follow-up rendered as a collapsible disclosure matching Grading.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const reportId = id(51, "b");
const metricTech = id(1, "a");

const report = {
  interview_id: reportId,
  type: "practice",
  status: "completed",
  overall_score: 68,
  started_at: "2026-12-28T10:00:00Z",
  completed_at: "2026-12-28T10:22:00Z",
  end_reason: "completed",
  summary:
    "Sound diagnostic instinct; expand on verification and rollout checks.",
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
      metric_id: metricTech,
      name: "Technical Accuracy",
      score: 68,
      weight: 100,
      question_count: 1,
    },
  ],
  graded_questions: [
    {
      question_number: 1,
      status: "graded",
      rubric_name: "Diagnose and resolve a scenario",
      difficulty: "medium",
      total: 67,
      earned: 8,
      max: 12,
      metrics: [
        {
          metric_id: metricTech,
          name: "Technical Accuracy",
          earned: 8,
          max: 12,
          score: 66.67,
        },
      ],
      criteria: [
        {
          criterion_id: id(1, "c"),
          name: "Follows a structured diagnosis",
          metric_id: metricTech,
          metric_name: "Technical Accuracy",
          points: 3,
          max_points: 4,
          evidence:
            "I would reproduce the issue in a small example before choosing an approach.",
          evidence_position: 1,
          feedback:
            "Reproduces the issue and checks a regression test before shipping.",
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
        "A deployment causes intermittent 502 errors on one endpoint. How do you investigate?",
      answer:
        "I would reproduce the issue in a small example before choosing an approach.",
      feedback: "Explain how you would verify the result.",
    },
    {
      position: 2,
      question_number: 1,
      kind: "follow_up",
      question: "What would you verify before shipping that change?",
      answer:
        "I would run a focused regression test and check the relevant metric after rollout.",
      feedback: "Good verification plan.",
    },
  ],
};

export default {
  name: "d1229-051-report-followup-disclosure",
  path: `/reports/${reportId}`,
  viewport: { width: 1100, height: 900 },
  user: candidate,
  api(url) {
    if (url.pathname === `/interviews/${reportId}/report`) return report;
  },
  async prepare(page) {
    const firstQuestion = page.locator("ol[role='list'] > li").first();
    await firstQuestion.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
  },
  selector: "ol[role='list'] > li",
};
