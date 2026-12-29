// Job Board cards: opened jobs no longer show a "Viewed" indicator beside the posted date.
import { candidate, id } from "./_batch-1216.mjs";

const posting = (n, title, loc, skills) => ({
  id: id(n, "3"),
  title,
  company_name: "Lotus Systems",
  location: loc,
  employment_type: "Full-time",
  salary_min: 2200,
  salary_max: 3500,
  salary_currency: "USD",
  seniority_level: "senior",
  created_at: "2026-12-20T08:00:00Z",
  published_at: "2026-12-20T08:00:00Z",
  top_skills: skills,
  required_skill_count: skills.length,
});

const items = [
  posting(1, "Backend Engineer at Lotus Systems", "Hồ Chí Minh", [
    "HTTP",
    "PostgreSQL",
  ]),
  posting(2, "Platform Engineer at Lotus Systems", "Đà Nẵng", [
    "Docker",
    "Terraform",
  ]),
];

export default {
  name: "d1229-058-job-board-no-viewed",
  path: "/jobs",
  viewport: { width: 1280, height: 760 },
  user: candidate,
  api(u) {
    if (u.pathname === "/job-board") {
      return {
        items,
        pagination: { limit: 20, offset: 0, total: items.length },
      };
    }
    const detail = items.find((p) => u.pathname === `/job-board/${p.id}`);
    if (detail) {
      return {
        ...detail,
        company_website: null,
        interview_duration: 30,
        interview_window_hours: 48,
        raw_text: "Build reliable services.",
        requirements: [{ name: "HTTP", target: "tool", type: "required" }],
        already_applied: false,
      };
    }
  },
  selector: "ul[aria-label]",
};
