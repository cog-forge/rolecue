// Recruiter dashboard: move Account Usage card under Needs your attention and remove the 4 bottom stat boxes.
const w = (days) => ({
  days,
  from: "2026-11-19T00:00:00+07:00",
  to: "2026-12-19T08:00:00+07:00",
});
const buckets = Array.from({ length: 30 }, (_, i) => ({
  applications: 2 + ((i * 3) % 7),
  interviews: 1 + ((i * 5) % 5),
  previous_applications: 1 + ((i * 2) % 5),
  previous_interviews: (i * 3) % 4,
}));
const overview = {
  generated_at: "2026-12-19T08:00:00+07:00",
  window: w(30),
  previous_window: w(30),
  applications: {
    pending: 1,
    interview_eligible: 0,
    interviewed: 8,
    approved: 1,
    rejected: 12,
    received_in_window: 21,
    received_in_previous_window: 4,
  },
  interviews: {
    completed_in_window: 11,
    completed_in_previous_window: 2,
    average_score: 78.5,
    previous_average_score: 70.1,
  },
  postings: { total: 9, open: 4, intake_closed: 1 },
  activity: { bucket_days: 1, buckets },
  top_postings: [
    {
      id: "66666666-6666-4666-8666-000000000001",
      title: "Platform Engineer at Mekong Labs",
      applications: 5,
      previous_applications: 0,
    },
    {
      id: "66666666-6666-4666-8666-000000000002",
      title: "Backend Engineer at Mekong Labs",
      applications: 4,
      previous_applications: 0,
    },
    {
      id: "66666666-6666-4666-8666-000000000003",
      title: "Frontend Engineer at Mekong Labs",
      applications: 4,
      previous_applications: 0,
    },
    {
      id: "66666666-6666-4666-8666-000000000004",
      title: "QA Automation Engineer at Mekong Labs",
      applications: 4,
      previous_applications: 0,
    },
  ],
};

export default {
  name: "recruiter-dashboard-usage-layout",
  path: "/recruiter/dashboard",
  viewport: { width: 1440, height: 1100 },
  api(u) {
    if (u.pathname === "/recruiter/overview") return overview;
    if (u.pathname === "/job-postings" || u.pathname === "/recruiter/applications")
      return { items: [], pagination: { limit: 1, offset: 0, total: 1 } };
    if (u.pathname === "/account/usage") {
      const windowDays = parseInt(u.searchParams.get("window") ?? "30", 10) || 30;
      return {
        window_days: windowDays,
        role: "recruiter",
        quotas: [
          { key: "daily_ai_actions", label: "Daily AI Actions", used: 1, limit: 100 },
          { key: "active_job_postings", label: "Active Job Postings", used: 9, limit: 20 },
          { key: "reusable_questions", label: "Reusable Question Bank", used: 24, limit: 100 },
        ],
        recruiter: {
          active_postings_count: 9,
          total_postings_count: 9,
          reusable_questions_count: 24,
          applications_in_window: 21,
          interviews_consumed_in_window: 11,
          qualified_in_window: 4,
          coins_spent_in_window: 168,
          coins_per_qualified: 42,
        },
      };
    }
  },
  selector: "main",
};
