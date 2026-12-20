import { id } from "./_batch-1216.mjs";

const admin = {
  id: id(1, "a"),
  full_name: "Admin User",
  email: "admin@example.com",
  role: "admin",
};

const row = (n, title, recruiter, email, created, status, resubmitted = false) => ({
  id: id(n, "d"),
  title,
  recruiter: { id: id(n, "b"), name: recruiter, email },
  created_at: created,
  status,
  resubmitted,
});

export default {
  name: "admin-moderation-queue-polish",
  path: "/admin/job-postings",
  viewport: { width: 1280, height: 800 },
  user: admin,
  api(u) {
    if (u.pathname === "/admin/job-postings") {
      return {
        items: [
          row(1, "Java Backend Engineer", "Nguyễn Quốc Bảo", "bao.recruiter@gmail.com", "2026-12-20T08:00:00Z", "pending"),
          row(2, "Platform Engineer at Lantern Digital", "Phạm Khánh Anh", "anh.recruiter@gmail.com", "2026-12-10T08:00:00Z", "pending", true),
          row(3, "Frontend Engineer at Lantern Digital", "Phạm Khánh Anh", "anh.recruiter@gmail.com", "2026-12-06T08:00:00Z", "pending"),
        ],
        pagination: { limit: 20, offset: 0, total: 3 },
      };
    }
  },
  selector: "main",
};
