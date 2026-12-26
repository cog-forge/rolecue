import { candidate, id } from "./_batch-1216.mjs";
const p = (n, title, company, loc, skills) => ({
  id: id(n, "3"), title, company_name: company, location: loc, employment_type: "Full-time", salary_min: 36000000, salary_max: 55200000, salary_currency: "VND",
  seniority_level: "senior", created_at: "2026-12-20T08:00:00Z", published_at: "2026-12-20T08:00:00Z", top_skills: skills, required_skill_count: skills.length,
});
const items = [p(1, "Backend Engineer at Lotus Systems", "Lotus Systems", "Hồ Chí Minh", ["HTTP", "PostgreSQL"]), p(2, "Platform Engineer at Lotus Systems", "Lotus Systems", "Đà Nẵng", ["Docker", "Terraform"]), p(3, "Frontend Engineer at Lotus Systems", "Lotus Systems", "Hà Nội", ["React", "TanStack Query"])];
export default {
  name: "job-board-no-chips", path: "/jobs", viewport: { width: 1280, height: 760 }, user: candidate,
  api(u) { if (u.pathname.startsWith("/job-board")) return { items, pagination: { limit: 20, offset: 0, total: items.length } }; },
  selector: "main",
};
