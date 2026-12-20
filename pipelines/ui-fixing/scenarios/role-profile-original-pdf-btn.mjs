import { candidate, id } from "./_batch-1216.mjs";

const pid = id(3, "e");

export default {
  name: "role-profile-original-pdf-btn",
  path: `/role-profiles/${pid}`,
  viewport: { width: 1280, height: 860 },
  user: candidate,
  api(u) {
    if (u.pathname === `/role-profiles/${pid}`) {
      return {
        id: pid,
        title: "Backend Engineer Intern (Go), Payments Platform",
        hasOriginalDocument: true,
        rawText: "Go, Gin, PostgreSQL, Docker, Kubernetes, Redis",
        seniorityLevel: "intern",
        requirements: [
          {
            name: "Kubernetes",
            target: "New",
            kind: "skill",
            category: "tool",
            type: "required",
            evidenceText: "Experience with Kubernetes.",
          },
          {
            name: "Docker",
            target: "Familiar",
            kind: "skill",
            category: "tool",
            type: "required",
            evidenceText: "Containerization with Docker.",
          },
          {
            name: "Redis",
            target: "Familiar",
            kind: "skill",
            category: "database",
            type: "required",
            evidenceText: "Caching with Redis.",
          },
        ],
        refinementNote: "",
        status: "review",
        createdAt: "2026-12-20T12:00:00Z",
      };
    }
  },
  selector: "main",
};
