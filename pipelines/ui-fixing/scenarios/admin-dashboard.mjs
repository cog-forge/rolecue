const buckets = Array.from({ length: 30 }, (_, i) => ({ practice: 8 + ((i * 7) % 15), recruitment: 3 + ((i * 5) % 9), previous_practice: 6 + ((i * 3) % 10), previous_recruitment: 2 + ((i * 4) % 6) }));
const overview = {
  generated_at: "2026-12-19T08:00:00+07:00",
  window: { days: 30, from: "2026-11-19T00:00:00+07:00", to: "2026-12-19T08:00:00+07:00" },
  previous_window: { days: 30, from: "2026-10-20T00:00:00+07:00", to: "2026-11-19T00:00:00+07:00" },
  accounts: { candidates: 1234, recruiters: 56, locked: 7, new_in_window: 89, new_in_previous_window: 60 },
  job_postings: { pending: 3, open: 4, intake_closed: 5, closed: 6, rejected: 2 },
  applications: { pending: 11, interview_eligible: 12, interviewed: 13, approved: 14, rejected: 15, submitted_in_window: 66, submitted_in_previous_window: 50 },
  interviews: { practice_started_in_window: 210, recruitment_started_in_window: 90, completed_in_window: 230, evaluation_failed: 4 },
  interview_activity: { bucket_days: 1, buckets },
  finance: { revenue_vnd: 1800000, previous_revenue_vnd: 1100000, successful_deposits: 31, coins_sold: 3200, coins_spent: 2100, coins_refunded: 34, unique_payers: 35, success_rate: 66.7 },
};
export default {
  name: "admin-dashboard",
  path: "/admin/dashboard",
  viewport: { width: 1280, height: 1100 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/overview") return overview;
    if (u.pathname === "/admin/ai-costs/alerts") return [];
  },
  selector: "main",
};
