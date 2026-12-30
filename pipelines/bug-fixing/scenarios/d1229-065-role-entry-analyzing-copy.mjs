// New Role Profile submission: analyzing status copy shortened to "Analyzing requirements".
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const pid = id(65, "e");
const draft = {
  id: pid,
  title: "",
  seniorityLevel: null,
  requirements: [],
  refinementNote: "",
  rawText:
    "We are hiring a Senior Backend Engineer with experience in Go, PostgreSQL, Redis, Kubernetes, and distributed systems.",
  hasOriginalDocument: false,
  status: "draft",
  createdAt: "2026-12-29T09:00:00Z",
};

export default {
  name: "d1229-065-role-entry-analyzing-copy",
  path: "/role-profiles/new",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  async api(url, method) {
    if (url.pathname === "/role-profiles" && method === "POST") return draft;
    if (url.pathname === `/role-profiles/${pid}/analyze` && method === "POST") {
      await new Promise((resolve) => setTimeout(resolve, 15000));
      return { ...draft, status: "review" };
    }
  },
  async prepare(page) {
    await page.locator("textarea").first().fill(draft.rawText);
    await page.locator("button[type='submit']").first().click();
    await page.locator("[role='status']").first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(200);
  },
  selector: "form",
};
