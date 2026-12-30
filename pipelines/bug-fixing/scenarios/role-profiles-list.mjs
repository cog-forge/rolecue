import { candidate, id } from "./_batch-1216.mjs";
const p = (n, title, status) => ({ id: id(n, "e"), title, status, seniorityLevel: "mid", createdAt: "2026-11-13T00:00:00Z" });
const items = [p(1, "Backend Engineer", "confirmed"), p(2, "Backend Engineer · JD extraction review", "review"), p(3, "Backend Engineer · private draft", "draft"), p(4, "Backend Engineer · alternate target", "confirmed")];
export default {
  name: "role-profiles-list",
  path: "/role-profiles",
  viewport: { width: 1280, height: 700 },
  user: candidate,
  api(u) { if (u.pathname === "/role-profiles") return { items, pagination: { limit: 20, offset: 0, total: items.length } }; },
  selector: "main",
};
