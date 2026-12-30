// Sign-in toast shows role-appropriate welcome copy for Admin/Recruiter instead of candidate practice prompt.
export default {
  name: "d1229-157-role-signin-toast",
  path: "/admin/voices?auth=signed-in",
  viewport: { width: 1280, height: 800 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/job-postings/pending-count") return { count: 0 };
    if (u.pathname === "/admin/ai-costs/alerts") return [];
    if (u.pathname === "/admin/voices")
      return {
        items: [
          {
            id: "77777777-7777-4777-8777-777777777777",
            name: "Aria",
            gender: "female",
            locale: "en-US",
            provider: "azure",
            provider_voice_id: "en-US-AriaNeural",
            is_active: true,
            in_use: false,
            job_posting_count: 0,
            interview_count: 0,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
        ],
        pagination: { limit: 50, offset: 0, total: 1 },
      };
  },
  wait: 1500,
  settle: 400,
};
