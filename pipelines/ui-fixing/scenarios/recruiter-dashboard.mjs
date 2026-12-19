const w = (days) => ({ days, from: "2026-11-19T00:00:00+07:00", to: "2026-12-19T08:00:00+07:00" });
const buckets = Array.from({ length: 30 }, (_, i) => ({ applications: 2 + ((i * 3) % 7), interviews: 1 + ((i * 5) % 5), previous_applications: 1 + ((i * 2) % 5), previous_interviews: (i * 3) % 4 }));
const overview = {
  generated_at: "2026-12-19T08:00:00+07:00", window: w(30), previous_window: w(30),
  applications: { pending: 11, interview_eligible: 12, interviewed: 13, approved: 14, rejected: 15, received_in_window: 66, received_in_previous_window: 50 },
  interviews: { completed_in_window: 23, completed_in_previous_window: 30, average_score: 78.5, previous_average_score: 70.1 },
  postings: { total: 15, open: 4, intake_closed: 5 },
  activity: { bucket_days: 1, buckets },
  top_postings: [
    { id: "66666666-6666-4666-8666-000000000001", title: "Backend Engineer at Lotus Systems", applications: 22, previous_applications: 15 },
    { id: "66666666-6666-4666-8666-000000000002", title: "Frontend Engineer at Lotus Systems", applications: 18, previous_applications: 20 },
    { id: "66666666-6666-4666-8666-000000000003", title: "QA Automation Engineer", applications: 9, previous_applications: 4 },
  ],
};
export default {
  name: "recruiter-dashboard",
  path: "/recruiter/dashboard",
  viewport: { width: 1280, height: 1000 },
  api(u) {
    if (u.pathname === "/recruiter/overview") return overview;
    if (u.pathname === "/job-postings" || u.pathname === "/recruiter/applications") return { items: [], pagination: { limit: 1, offset: 0, total: 3 } };
  },
  selector: "main",
};
