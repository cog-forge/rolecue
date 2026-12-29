import { candidate, id } from "./_batch-1216.mjs";
const pid = id(1, "e");
export default {
  name: "role-profile-analyze",
  path: `/role-profiles/${pid}`,
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(u) {
    if (u.pathname === `/role-profiles/${pid}`)
      return { id: pid, title: "Backend Engineer", hasOriginalDocument: false, rawText: "Go, PostgreSQL, AWS", seniorityLevel: "senior", requirements: [], refinementNote: "", status: "draft", createdAt: "2026-11-13T00:00:00Z" };
  },
  selector: "main",
};
