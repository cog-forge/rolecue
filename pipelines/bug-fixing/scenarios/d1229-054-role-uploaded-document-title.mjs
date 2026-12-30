// Role Profile review step: source document pane heading renamed from "Job description" to "Uploaded document".
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const pid = id(54, "e");

export default {
  name: "d1229-054-role-uploaded-document-title",
  path: `/role-profiles/${pid}`,
  viewport: { width: 1280, height: 900 },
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
        rawText: "Build APIs in Go and maintain PostgreSQL schemas.",
        hasOriginalDocument: true,
        status: "review",
        createdAt: "2026-12-28T09:00:00Z",
      };
  },
  selector: "main",
};
