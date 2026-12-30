// StepBar on Role Profile review: completed step 1 uses green bar and green checkmark distinct from the blue current step.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const pid = id(55, "e");

export default {
  name: "d1229-055-stepbar-done-green",
  path: `/role-profiles/${pid}`,
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(url) {
    if (url.pathname === `/role-profiles/${pid}`)
      return {
        id: pid,
        title: "Backend Engineer",
        seniorityLevel: "mid",
        requirements: [
          {
            name: "Go",
            target: "Proficient",
            kind: "skill",
            category: "programming_language",
            type: "required",
            evidenceText: "Build APIs in Go",
          },
        ],
        refinementNote: "",
        rawText: "Build APIs in Go.",
        hasOriginalDocument: false,
        status: "review",
        createdAt: "2026-12-28T09:00:00Z",
      };
  },
  selector: "main ol[aria-label]",
};
