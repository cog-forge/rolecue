// Sign-in toast shows role-appropriate welcome copy for Admin/Recruiter instead of candidate practice prompt.
export default {
  name: "d1229-157-role-signin-toast",
  path: "/admin/dashboard?auth=signed-in",
  viewport: { width: 1280, height: 800 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/job-postings/pending-count") return { count: 0 };
    if (u.pathname === "/admin/ai-costs/alerts") return [];
    if (u.pathname === "/admin/overview")
      return {
        users: { total: 42, candidates: 30, recruiters: 10, admins: 2 },
        interviews: { total: 120, completed: 100, active: 2 },
        postings: { live: 12, pending: 0 },
        revenue: { total_vnd: 0, period_vnd: 0 },
      };
  },
  wait: 1500,
  settle: 400,
};
