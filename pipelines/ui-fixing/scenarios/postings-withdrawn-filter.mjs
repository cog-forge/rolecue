import base from "./postings-list.mjs";
// One draft the Recruiter pulled back from admin review; the API returns it only for ?withdrawn=true.
const withdrawn = {
  id: "66666666-6666-4666-8666-000000000009", title: "Java Backend Engineer", status: "pending", reject_reason: null, location: "Hà Nội",
  employment_type: "full_time", interview_slot: null, core_question_count: 20, review_submitted: false, review_withdrawn_at: "2026-12-20T09:00:00Z",
  created_at: "2026-12-20T08:00:00Z", updated_at: "2026-12-20T09:00:00Z",
};
export default {
  ...base, name: "postings-withdrawn-filter", path: "/recruiter/job-postings?status=withdrawn", viewport: { width: 1100, height: 520 },
  api(u, m, b) {
    if (u.pathname === "/job-postings" && u.searchParams.get("withdrawn") === "true")
      return { items: [withdrawn], pagination: { limit: 20, offset: 0, total: 1 } };
    return base.api(u, m, b);
  },
};
