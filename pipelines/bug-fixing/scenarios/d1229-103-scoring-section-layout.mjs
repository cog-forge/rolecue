// Question popup > Scoring section: compact accordion without guide header block, structured score rows.
import { qbankApi, item } from "./_qbank.mjs";

const rubricId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const rubric = {
  id: rubricId,
  name: "Trade-off & System Design",
  description:
    "Evaluates whether the candidate clearly explains each option, weighs trade-offs, and justifies their decision.",
  question_type: "practical",
  scope: "system",
  is_active: true,
  updated_at: "2026-12-01T00:00:00Z",
  created_at: "2026-12-01T00:00:00Z",
  criteria_count: 3,
  max_points: 10,
  is_own: false,
  can_manage: false,
  locked: false,
  reference_count: 0,
  criteria: [
    {
      id: "cccccccc-cccc-4ccc-8ccc-000000000001",
      metric_id: "dddddddd-dddd-4ddd-8ddd-000000000001",
      metric_name: "Technical Accuracy",
      name: "Describes each option correctly",
      max_points: 3,
      scoring_guide:
        "0 = Incorrect or missing; 1 = Describes one option accurately; 2 = Describes both with minor gaps; 3 = Clear and accurate for all options",
    },
    {
      id: "cccccccc-cccc-4ccc-8ccc-000000000002",
      metric_id: "dddddddd-dddd-4ddd-8ddd-000000000002",
      metric_name: "Problem-Solving & Approach",
      name: "Chooses an option and justifies it",
      max_points: 4,
      scoring_guide:
        "0 = No choice made; 1 = A choice with no reasons; 2 = Generic reasons, not tied to the situation; 3 = Justified with the facts of the situation; 4 = Facts, costs and risks of the options not chosen",
    },
    {
      id: "cccccccc-cccc-4ccc-8ccc-000000000003",
      metric_id: "dddddddd-dddd-4ddd-8ddd-000000000003",
      metric_name: "Communication",
      name: "Communicates clearly",
      max_points: 3,
      scoring_guide:
        "0 = Hard to follow; 1 = Partially structured; 2 = Clear and concise; 3 = Well structured with concrete examples",
    },
  ],
};

const q = item(48, {
  rubric_id: rubricId,
  rubric_name: rubric.name,
  expected_answer:
    "Compare optimistic locking with version checks against SELECT FOR UPDATE based on contention.",
});

export default {
  name: "d1229-103-scoring-section-layout",
  path: "/recruiter/question-bank?peek=QB-48",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/QB-48") return q;
    if (u.pathname === "/recruiter/question-bank/custom-fields")
      return { fields: [] };
    if (u.pathname === `/rubrics/${rubricId}`) return rubric;
    if (u.pathname === "/rubrics")
      return {
        items: [rubric],
        pagination: { limit: 100, offset: 0, total: 1 },
      };
    return qbankApi(u, m, b);
  },
  async prepare(page) {
    await page.waitForSelector("section[aria-labelledby='qb-scoring-h']", {
      timeout: 10000,
    });
    const trigger = page.getByText("Chooses an option and justifies it");
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await page.waitForTimeout(300);
  },
  selector: "section[aria-labelledby='qb-scoring-h']",
};
