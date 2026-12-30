// Report header uses "Left early" badge and "Ended ..." timestamp when the candidate left early instead of "Completed".
const id = "ec83eaea-8245-4e4c-8f8c-52bd17c55871";

const scenario = {
  name: "d1229-160-ended-status-consistency",
  path: `/reports/${id}`,
  viewport: { width: 1280, height: 820 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === `/interviews/${id}/report`)
      return {
        interview_id: id,
        type: "practice",
        status: "completed",
        overall_score: 51.89,
        started_at: "2026-12-28T13:05:00Z",
        completed_at: "2026-12-28T13:11:00Z",
        end_reason: "left",
        question_count: 5,
        summary: "Partial practice session ended early.",
        breakdown: [
          {
            metric_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
            name: "Technical Accuracy",
            score: 52,
            weight: 1,
          },
        ],
        questions: [],
        graded_questions: [],
      };
    if (u.pathname === `/analytics/interviews/${id}/delta`) return null;
  },
  selector: "main",
};

// The card below has no mock data and is not part of this bug.
const prepare = scenario.prepare;
scenario.prepare = async (page) => {
  await prepare?.(page);
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    for (const button of document.querySelectorAll("button"))
      if (/try again/i.test(button.textContent ?? ""))
        button.closest("[class*='rounded']:not(button)")?.remove();
  });
};

export default scenario;
