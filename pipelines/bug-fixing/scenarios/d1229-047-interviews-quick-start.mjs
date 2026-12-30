// Candidate Interviews hub Quick start card: shows one featured confirmed Role Profile without the secondary list.
import { candidate, id } from "./_batch-1216.mjs";

const profiles = [
  {
    id: id(1, "e"),
    title: "Backend Engineer · alternate target",
    seniorityLevel: "junior",
    status: "confirmed",
    createdAt: "2026-12-20T08:00:00Z",
  },
  {
    id: id(2, "e"),
    title: "Backend Engineer",
    seniorityLevel: "junior",
    status: "confirmed",
    createdAt: "2026-12-18T08:00:00Z",
  },
];

export default {
  name: "d1229-047-interviews-quick-start",
  path: "/interviews",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(u) {
    if (u.pathname === "/interviews") {
      return { items: [], total: 0, page: 1, page_size: 100 };
    }
    if (u.pathname === "/role-profiles") {
      return {
        items: profiles,
        pagination: { limit: 20, offset: 0, total: profiles.length },
      };
    }
  },
  selector: "section[aria-labelledby='practice-shortcuts']",
};
