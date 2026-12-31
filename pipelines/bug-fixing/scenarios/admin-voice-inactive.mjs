// The empty Inactive tab has to say how a voice becomes inactive.
export default {
  name: "admin-voice-inactive",
  path: "/admin/voices?status=inactive",
  viewport: { width: 1280, height: 760 },
  user: { role: "admin", full_name: "Ada Admin", email: "admin@example.com" },
  api(url) {
    if (url.pathname.startsWith("/admin/voice")) return { items: [], pagination: { limit: 9, offset: 0, total: 0 } };
    return undefined;
  },
};
