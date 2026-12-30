// Job board salary filter popover: before the fix it offers a USD/VND currency toggle; after the fix it is USD-only.
import { candidate, id } from "./_batch-1216.mjs";

const p = (n, title, company, loc, min, max, skills) => ({
  id: id(n, "3"),
  title,
  company_name: company,
  location: loc,
  employment_type: "Full-time",
  salary_min: min,
  salary_max: max,
  salary_currency: "USD",
  seniority_level: "senior",
  created_at: "2026-12-20T08:00:00Z",
  published_at: "2026-12-20T08:00:00Z",
  top_skills: skills,
  required_skill_count: skills.length,
});

const items = [
  p(1, "Backend Engineer", "Lotus Systems", "Hồ Chí Minh", 1800, 2800, [
    "Go",
    "PostgreSQL",
  ]),
  p(2, "Platform Engineer", "Lotus Systems", "Đà Nẵng", 2200, 3400, [
    "Docker",
    "Terraform",
  ]),
  p(3, "Frontend Engineer", "Lotus Systems", "Hà Nội", 1500, 2400, [
    "React",
    "TypeScript",
  ]),
];

export default {
  name: "d1229-089-salary-usd-only",
  path: "/jobs",
  viewport: { width: 1280, height: 760 },
  user: candidate,
  api(u) {
    if (u.pathname.startsWith("/job-board"))
      return {
        items,
        pagination: { limit: 20, offset: 0, total: items.length },
      };
  },
  async prepare(page) {
    await page.getByRole("button", { name: /^Salary:/ }).click();
    await page.waitForTimeout(500);
  },
  selector: "[role='dialog']",
};
