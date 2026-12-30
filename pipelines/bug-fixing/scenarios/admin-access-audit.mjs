const rid = "11111111-1111-4111-8111-111111111111";
const entry = (n, action, who, cand, post, ts) => ({
  id: `44444444-4444-4444-8444-${String(n).padStart(12, "0")}`, recruiter_id: rid, application_id: `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`,
  interview_id: `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`, action, created_at: ts,
  recruiter_name: who, recruiter_email: "bao.recruiter@gmail.com", candidate_name: cand, job_posting_title: post,
});
const items = [
  entry(1, "transcript_view", "Nguyễn Quốc Bảo", "Nguyễn Quốc Bảo", "QA Automation Engineer at Lotus Systems", "2026-12-18T14:21:00Z"),
  entry(2, "recording_view", "Nguyễn Quốc Bảo", "Nguyễn Quốc Bảo", "QA Automation Engineer at Lotus Systems", "2026-12-18T14:21:00Z"),
  entry(3, "video_analysis_view", "Nguyễn Quốc Bảo", "Trần Minh Khang", "Backend Engineer at Lotus Systems", "2026-12-14T11:44:00Z"),
  entry(4, "recording_view", "Nguyễn Quốc Bảo", "Trần Minh Khang", "Backend Engineer at Lotus Systems", "2026-12-14T11:43:00Z"),
  entry(5, "transcript_view", "Nguyễn Quốc Bảo", "Trần Minh Khang", "Backend Engineer at Lotus Systems", "2026-12-14T11:43:00Z"),
];
export default {
  name: "admin-access-audit",
  path: "/admin/access-audit",
  viewport: { width: 1280, height: 700 },
  user: { role: "admin", full_name: "Admin" },
  api(u) { if (u.pathname === "/admin/access-audit") return { items, total: 130, page: 1, page_size: 20 }; },
  selector: "main",
};
