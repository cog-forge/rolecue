export default {
  name: "d1229-043-history-header",
  path: "/history",
  viewport: { width: 1280, height: 500 },
  wait: 6000,
  user: {
    role: "candidate",
    full_name: "Cam Candidate",
    email: "cam@example.com",
  },
  api(url) {
    if (url.pathname === "/interviews")
      return {
        items: [],
        total: 0,
        page: 1,
        page_size: 20,
        pagination: { limit: 20, offset: 0, total: 0 },
      };
  },
};
