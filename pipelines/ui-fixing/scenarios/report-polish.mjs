import { candidate, id } from "./_batch-1216.mjs";

const reportId = id(2, "b");
const profileId = id(1, "e");
const itemId = id(1, "f");

const report = {
  interview_id: reportId,
  type: "practice",
  status: "completed",
  end_reason: "stopped_early",
  question_count: 8,
  overall_score: 0,
  started_at: "2026-12-20T13:24:00Z",
  completed_at: "2026-12-20T13:26:00Z",
  summary: null,
  scoring: {
    method: "rubric",
    outcome: "complete",
    withheld_reason: null,
    assigned_questions: 8,
    graded_questions: 3,
    weight_total: 100,
    decimals: 2,
  },
  breakdown: [
    {
      metric_id: id(1, "a"),
      name: "Answer Relevance",
      score: 0,
      weight: 50,
      question_count: 8,
    },
    {
      metric_id: id(2, "a"),
      name: "Technical Accuracy",
      score: 0,
      weight: 50,
      question_count: 8,
    },
  ],
  graded_questions: [
    {
      question_number: 1,
      status: "skipped",
      rubric_name: null,
      difficulty: "hard",
      counted_as_zero: false,
      total: 0,
      earned: 0,
      max: 10,
      metrics: [],
      criteria: [],
    },
    ...[4, 5, 6, 7, 8].map((n) => ({
      question_number: n,
      status: "not_answered",
      rubric_name: null,
      difficulty: "medium",
      counted_as_zero: true,
      total: 0,
      earned: 0,
      max: 10,
      metrics: [],
      criteria: [],
    })),
  ],
  questions: [
    {
      position: 1,
      question_number: 1,
      kind: "core",
      question:
        "What are panic, recover, and defer in Go, and how should they be used for robust error recovery in web handlers?",
      answer: null,
      skipped: true,
      feedback: null,
    },
  ],
};

export default {
  name: "report-polish",
  path: `/reports/${reportId}`,
  viewport: { width: 1200, height: 1400 },
  user: candidate,
  api(u) {
    if (u.pathname === `/interviews/${reportId}/report`) return report;
    if (u.pathname === `/interviews/${reportId}`) {
      return {
        id: reportId,
        type: "practice",
        role_profile_id: profileId,
        focus_item_id: itemId,
        application_id: null,
        avatar_id: null,
        voice_id: null,
        started_at: "2026-12-20T13:24:00Z",
        completed_at: "2026-12-20T13:26:00Z",
        question_count: 8,
        answered_count: 0,
      };
    }
    if (u.pathname === `/role-profiles/${profileId}/roadmap`) {
      return {
        id: id(1, "a"),
        role_profile_id: profileId,
        generation_status: "ready",
        learning_status: "in_progress",
        progress_percent: 0,
        completed_items: 0,
        total_items: 1,
        practice_started: true,
        update_state: "up_to_date",
        pending_result_count: 0,
        window_size: 5,
        achieved_threshold: 80,
        items: [
          {
            id: itemId,
            title: "Go and Gin framework",
            description: "Core Go and Gin fundamentals.",
            position: 1,
            score: 0,
            evidence_question_count: 3,
            learning_status: "in_progress",
            last_evaluated_at: "2026-12-20T13:26:00Z",
          },
        ],
      };
    }
    if (
      u.pathname ===
      `/role-profiles/${profileId}/roadmap/items/${itemId}/history`
    ) {
      return {
        items: [
          {
            interview_id: reportId,
            question_number: 1,
            result: "skipped",
            score: 0,
            question_text: null,
            evaluated_at: "2026-12-20T13:26:00Z",
            in_current_window: true,
          },
        ],
        pagination: { total: 1, limit: 100, offset: 0 },
      };
    }
  },
  selector: "main",
};
