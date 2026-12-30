import { id } from "./_batch-1216.mjs";
const recruiters = ["Nguyễn Quốc Bảo", "Phạm Khánh Anh", "Trần Minh Khang"];
const items = Array.from({ length: 6 }, (_, i) => ({
  id: id(i + 1, "3"), title: ["Java Backend Engineer", "Platform Engineer at Lantern Digital", "Frontend Engineer at Saigon Studio"][i % 3],
  status: "pending", recruiter: { id: id(i + 1, "2"), name: recruiters[i % 3], email: `r${i}@example.com` }, created_at: "2026-12-1" + (i % 9) + "T08:00:00Z",
}));
export default {
  name: "admin-queue-dropdown", path: "/admin/job-postings", viewport: { width: 1280, height: 640 }, user: { role: "admin", full_name: "Admin" },
  api(u) { if (u.pathname === "/admin/job-postings") return { items, pagination: { limit: 20, offset: 0, total: items.length } }; },
  selector: "main",
};
