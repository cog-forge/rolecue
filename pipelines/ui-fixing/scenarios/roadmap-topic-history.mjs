import { candidate, id } from "./_batch-1216.mjs";

const profileId = id(1, "e");
const itemId = id(1, "f");

const roadmap = {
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
      description: "Practice core Go language fundamentals and Gin.",
      position: 1,
      score: 0,
      evidence_question_count: 3,
      learning_status: "in_progress",
      last_evaluated_at: "2026-12-20T13:26:00Z",
    },
  ],
};

export default {
  name: "roadmap-topic-history",
  path: `/role-profiles/${profileId}/roadmap`,
  viewport: { width: 1280, height: 860 },
  user: candidate,
  api(u) {
    if (u.pathname === `/role-profiles/${profileId}/roadmap`) return roadmap;
    if (u.pathname === `/role-profiles/${profileId}`)
      return {
        id: profileId,
        title: "Backend Engineer Intern (Go)",
        hasOriginalDocument: false,
        rawText: "Go, Gin",
        seniorityLevel: "intern",
        requirements: [],
        refinementNote: "",
        status: "confirmed",
        createdAt: "2026-12-20T12:00:00Z",
      };
    if (u.pathname === `/role-profiles/${profileId}/roadmap/items/${itemId}/history`) {
      return {
        items: [1, 2, 3].map((n) => ({
          interview_id: id(n, "c"),
          question_number: n,
          result: "skipped",
          question_text: null,
          score: 0,
          in_current_window: true,
          evaluated_at: "2026-12-20T13:26:00Z",
        })),
        pagination: { total: 3, limit: 20, offset: 0 },
      };
    }
  },
  async prepare(page) {
    await page.getByRole("button", { name: /View topic history/i }).click();
    await page.getByRole("dialog").waitFor({ state: "visible" });
    await page.getByText(/In the current score window/i).first().waitFor({ timeout: 5000 });
  },
  selector: "[role='dialog']",
};
