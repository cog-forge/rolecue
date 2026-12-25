import { candidate, id, paged } from "./_batch-1216.mjs";
const row = (n, title, day) => ({
  id: id(n, "b"), type: "recruitment", started_at: `2026-12-${day}T08:00:00Z`, completed_at: `2026-12-${day}T08:30:00Z`, evaluation_status: "completed",
  status: "completed", score: null, score_outcome: "withheld", role_profile_title: null, job_posting_title: title, application_id: id(n, "c"),
});
const items = [row(1, "Backend Engineer at Saigon Product Studio", "18"), row(2, "QA Automation Engineer at Mekong Labs", "18"), row(3, "Frontend Engineer at Mekong Labs", "17")];
export default {
  name: "history-button-no-count", path: "/history", viewport: { width: 1100, height: 640 }, user: candidate,
  api(url) { if (url.pathname === "/interviews") return { ...paged(items, 25), page_size: 10 }; },
  selector: "main",
};
