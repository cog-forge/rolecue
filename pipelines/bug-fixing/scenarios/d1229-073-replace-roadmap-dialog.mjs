// Replace roadmap confirmation dialog: fixed width, aligned header with close-button clearance, and concise description.
import { candidate, id } from "./_batch-1216.mjs";

const profileId = id(1, "e");
const item = (n, title) => ({
  id: id(n, "f"),
  title,
  description:
    "Study the core services and practise explaining the trade-offs.",
  position: n,
  score: null,
  evidence_question_count: 0,
  learning_status: "not_started",
  last_evaluated_at: null,
});

const roadmap = {
  id: id(1, "a"),
  role_profile_id: profileId,
  generation_status: "ready",
  learning_status: "not_started",
  progress_percent: 0,
  completed_items: 0,
  total_items: 3,
  practice_started: false,
  update_state: "up_to_date",
  pending_result_count: 0,
  window_size: 5,
  achieved_threshold: 80,
  items: [
    item(1, "Relational Databases and SQL"),
    item(2, "API Versioning and REST"),
    item(3, "Spring Boot Frameworks"),
  ],
};

export default {
  name: "d1229-073-replace-roadmap-dialog",
  path: `/role-profiles/${profileId}/roadmap`,
  viewport: { width: 1280, height: 900 },
  user: candidate,
  api(u) {
    if (u.pathname === `/role-profiles/${profileId}/roadmap`) return roadmap;
    if (u.pathname === `/role-profiles/${profileId}`) {
      return {
        id: profileId,
        title: "Java Backend Engineer",
        hasOriginalDocument: false,
        rawText: "Java",
        seniorityLevel: "junior",
        requirements: [],
        refinementNote: "",
        status: "confirmed",
        createdAt: "2026-11-13T00:00:00Z",
      };
    }
  },
  async prepare(page) {
    await page.getByRole("button", { name: "Regenerate roadmap" }).click();
    await page.getByRole("dialog").waitFor({ state: "visible" });
  },
  selector: "[role='dialog']",
};
