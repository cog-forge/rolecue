// Role Profile review step: "What should we focus on?" chips and textarea removed; Save/Build actions follow Technical requirements directly.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const pid = id(52, "e");

export default {
  name: "d1229-052-role-review-no-focus-note",
  path: `/role-profiles/${pid}`,
  viewport: { width: 1280, height: 900 },
  user: candidate,
  api(url) {
    if (url.pathname === `/role-profiles/${pid}`)
      return {
        id: pid,
        title: "Senior Backend Engineer",
        seniorityLevel: "senior",
        requirements: [
          {
            name: "Go",
            target: "Proficient",
            kind: "skill",
            category: "programming_language",
            type: "required",
            evidenceText: "5+ years building production services in Go",
          },
          {
            name: "PostgreSQL",
            target: "Proficient",
            kind: "skill",
            category: "database",
            type: "required",
            evidenceText:
              "Strong PostgreSQL indexing and query tuning experience",
          },
        ],
        refinementNote: "",
        rawText:
          "5+ years building production services in Go. Strong PostgreSQL indexing and query tuning experience.",
        hasOriginalDocument: false,
        status: "review",
        createdAt: "2026-12-28T09:00:00Z",
      };
  },
  async prepare(page) {
    await page
      .locator("button[type='submit']")
      .first()
      .scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
  },
  selector: "form",
};
