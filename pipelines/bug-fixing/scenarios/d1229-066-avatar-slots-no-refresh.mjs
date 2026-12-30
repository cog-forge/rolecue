import { candidate } from "./_batch-1216.mjs";

export default {
  name: "d1229-066-avatar-slots-no-refresh",
  path: "/avatar-studio",
  viewport: { width: 1280, height: 640 },
  user: candidate,
  api(u) {
    if (u.pathname === "/inventory")
      return { capacity: 5, used: 5, available: 0, is_full: true };
    if (u.pathname === "/inventory/avatars")
      return { items: [], pagination: { limit: 12, offset: 0, total: 0 } };
  },
  selector: "main",
};
