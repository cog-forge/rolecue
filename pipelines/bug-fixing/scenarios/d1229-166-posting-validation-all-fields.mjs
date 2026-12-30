// New Job Posting: shows validation errors on Seniority, Location, Employment type, and Min > Max salary on the very first submit even when other fields also fail.
export default {
  name: "d1229-166-posting-validation-all-fields",
  path: "/recruiter/job-postings/new",
  viewport: { width: 1280, height: 1100 },
  api(u) {
    if (u.pathname === "/recruiter/applications/pending-count")
      return { count: 0 };
    if (u.pathname === "/avatars")
      return { items: [], pagination: { limit: 20, offset: 0, total: 0 } };
    if (u.pathname === "/voices") return { items: [] };
    if (u.pathname === "/job-postings/locations") return { locations: [] };
  },
  async prepare(page) {
    const submit = page.locator('button[type="submit"]').first();
    if (await submit.isVisible()) await submit.click();
  },
  selector: "main",
};
