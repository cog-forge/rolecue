// Job Board filter row: all dropdowns including Location use a consistent ChevronDown icon.
export default {
  name: "d1229-164-dropdown-chevron-consistency",
  path: "/jobs",
  viewport: { width: 1280, height: 760 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === "/job-postings/new-today-count") return { count: 0 };
    if (u.pathname === "/job-postings")
      return {
        items: [],
        pagination: { limit: 20, offset: 0, total: 0 },
      };
    if (u.pathname === "/job-postings/locations")
      return { locations: ["Ho Chi Minh City", "Hanoi", "Remote"] };
  },
  selector: "main",
};
