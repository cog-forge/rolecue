// Technical requirements list: thinner 1px focus ring on requirement name input and increased row spacing so the ring never overlaps the type label below.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const pid = id(64, "e");

export default {
  name: "d1229-064-requirement-row-focus-spacing",
  path: `/role-profiles/${pid}`,
  viewport: { width: 1280, height: 900 },
  user: candidate,
  api(url) {
    if (url.pathname === `/role-profiles/${pid}`)
      return {
        id: pid,
        title: "Platform Engineer",
        seniorityLevel: "senior",
        requirements: [
          {
            name: "OpenTelemetry",
            target: "Proficient",
            kind: "skill",
            category: "tool",
            type: "required",
            evidenceText: "Instrument distributed services with OpenTelemetry",
          },
          {
            name: "PostgreSQL",
            target: "Proficient",
            kind: "skill",
            category: "database",
            type: "required",
            evidenceText: "Operate high-throughput PostgreSQL clusters",
          },
        ],
        refinementNote: "",
        rawText:
          "Instrument distributed services with OpenTelemetry and operate high-throughput PostgreSQL clusters.",
        hasOriginalDocument: false,
        status: "review",
        createdAt: "2026-12-28T09:00:00Z",
      };
  },
  async prepare(page) {
    const input = page.locator("#requirement-0-name");
    await input.scrollIntoViewIfNeeded();
    await input.click();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await page.waitForTimeout(200);
  },
  selector: "fieldset:has(#requirement-0-name)",
};
