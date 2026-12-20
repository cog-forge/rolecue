import { candidate, id } from "./_batch-1216.mjs";

const posting = (n, title, company, location, level, min, max, reqs) => ({
  id: id(n, "d"),
  title,
  company_name: company,
  location,
  employment_type: "full_time",
  salary_min: min,
  salary_max: max,
  seniority_level: level,
  interview_duration: 30,
  raw_text: `${title} at ${company}\nBuild reliable distributed systems.`,
  top_skills: reqs,
  required_skill_count: reqs.length,
  requirements: reqs.map((r) => ({ name: r, target: "Proficient", type: "required" })),
  published_at: "2026-12-20T08:00:00Z",
  created_at: "2026-12-20T08:00:00Z",
});

const items = [
  posting(1, "Backend Engineer at Lotus Systems", "Lotus Systems", "Hồ Chí Minh", "senior", 36000000, 55200000, ["HTTP", "PostgreSQL"]),
  posting(2, "Platform Engineer at Lotus Systems", "Lotus Systems", "Đà Nẵng", "lead", 39000000, 59400000, ["Docker", "Terraform"]),
  posting(3, "Frontend Engineer at Lotus Systems", "Lotus Systems", "Hà Nội", "junior", 25500000, 40500000, ["React", "TanStack Query"]),
];

export default {
  name: "job-board-polish",
  path: "/jobs",
  viewport: { width: 1280, height: 860 },
  user: candidate,
  api(u) {
    if (u.pathname === "/job-board") {
      return { items, pagination: { limit: 20, offset: 0, total: items.length } };
    }
    const match = u.pathname.match(/^\/job-board\/([^/]+)$/);
    if (match) {
      return items.find((p) => p.id === match[1]) ?? items[0];
    }
    if (u.pathname === "/applications") {
      return { items: [], total: 0, page: 1, page_size: 20 };
    }
  },
  selector: "main",
};
