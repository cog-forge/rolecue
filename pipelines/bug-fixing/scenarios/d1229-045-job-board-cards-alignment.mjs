// Job Board: job cards omit skill tags, and the filter row stretches to align with the sort control and detail panel.
import { candidate, id } from "./_batch-1216.mjs";

const posting = (n, title, loc, skills, totalSkills) => ({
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
  required_skill_count: totalSkills,
});

const items = [
  posting(
    1,
    "Java Backend Engineer",
    "Hồ Chí Minh",
    ["API design", "Checkstyle", "Docker"],
    16,
  ),
  posting(
    2,
    "Platform Engineer at Lotus Systems",
    "Đà Nẵng",
    ["Docker", "Terraform"],
    2,
  ),
];

export default {
  name: "d1229-045-job-board-cards-alignment",
  path: "/jobs",
  viewport: { width: 1280, height: 820 },
  user: candidate,
  api(u) {
    if (u.pathname === "/job-board") {
      return {
        items,
        pagination: { limit: 20, offset: 0, total: 26 },
      };
    }
    const detail = items.find((p) => u.pathname === `/job-board/${p.id}`);
    if (detail) {
      return {
        ...detail,
        company_website: null,
        interview_duration: 30,
        interview_window_hours: 48,
        raw_text: "Build reliable backend services.",
        requirements: [
          { name: "API design", target: "concept", type: "required" },
          { name: "Checkstyle", target: "tool", type: "required" },
          { name: "Docker", target: "tool", type: "required" },
        ],
        already_applied: false,
      };
    }
  },
  selector: "section",
};
