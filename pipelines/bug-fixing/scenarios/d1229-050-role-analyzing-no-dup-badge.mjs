// Role Profile detail while analyzing: duplicate Analyzing badge under the header is hidden, keeping only the status card below.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const pid = id(50, "e");

export default {
  name: "d1229-050-role-analyzing-no-dup-badge",
  path: `/role-profiles/${pid}`,
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(url) {
    if (url.pathname === `/role-profiles/${pid}`)
      return {
        id: pid,
        title: "Senior Backend Engineer",
        seniorityLevel: "senior",
        requirements: [],
        refinementNote: "",
        rawText:
          "We are looking for a Senior Backend Engineer experienced with Go, PostgreSQL, Redis, and distributed systems.",
        hasOriginalDocument: false,
        status: "analyzing",
        createdAt: "2026-12-28T09:00:00Z",
      };
  },
  selector: "main",
};
