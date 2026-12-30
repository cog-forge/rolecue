// Admin Interview Sessions: Recruitment sessions with null score display "Private (Recruiter only)" instead of "Not scored".
export default {
  name: "d1229-170-admin-recruitment-score-private",
  path: "/admin/interviews",
  viewport: { width: 1280, height: 820 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/job-postings/pending-count") return { count: 0 };
    if (u.pathname === "/admin/ai-costs/alerts") return [];
    if (u.pathname === "/admin/interviews")
      return {
        items: [
          {
            id: "1e6cb73c-1b7e-490d-a5c2-cc8785bf6f02",
            type: "recruitment",
            status: "completed",
            score: null,
            has_report: true,
            has_recording: true,
            question_count: 6,
            turn_count: 14,
            started_at: "2026-12-28T08:00:00Z",
            completed_at: "2026-12-28T08:25:00Z",
            end_reason: "completed",
            owner: {
              id: "11111111-1111-4111-8111-111111111111",
              name: "Ta Ngoc Lan",
              email: "lan@example.com",
            },
            job_posting: {
              id: "22222222-2222-4222-8222-222222222222",
              title: "Platform Engineer at Lotus Systems",
            },
            role_profile: null,
          },
          {
            id: "2e6cb73c-1b7e-490d-a5c2-cc8785bf6f03",
            type: "practice",
            status: "pending",
            score: null,
            has_report: false,
            has_recording: false,
            question_count: 5,
            turn_count: 10,
            started_at: "2026-12-28T09:00:00Z",
            completed_at: null,
            end_reason: null,
            owner: {
              id: "33333333-3333-4333-8333-333333333333",
              name: "Nguyen Quoc Bao",
              email: "bao@example.com",
            },
            job_posting: null,
            role_profile: {
              id: "44444444-4444-4444-8444-444444444444",
              title: "Backend Engineer",
            },
          },
        ],
        total: 2,
        page: 1,
        page_size: 20,
      };
  },
  selector: "main",
};
