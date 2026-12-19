import { candidate } from "./_batch-1216.mjs";
export default {
  name: "avatar-slots-card",
  path: "/avatar-studio",
  viewport: { width: 1280, height: 640 },
  user: candidate,
  api(u) {
    if (u.pathname === "/inventory") return { capacity: 3, used: 3, available: 0, is_full: true };
    if (u.pathname === "/inventory/avatars") return { items: [], pagination: { limit: 12, offset: 0, total: 0 } };
  },
  selector: "main",
};
