const pid = "33333333-3333-4333-8333-333333333333";
const posting = {
  id: pid, title: "Senior QA Engineer", status: "closed", reject_reason: null,
  raw_text: "We test payment services end to end. ".repeat(4), has_document: false, seniority_level: "senior",
  requirements: [{ name: "HTTP", target: "tool", type: "required" }, { name: "Playwright", target: "tool", type: "required" }],
  location: "Remote", employment_type: "full_time", salary_min: 28500000, salary_max: 44700000, salary_currency: "VND", interview_duration: 30,
  interview_slot: 6, required_avatar: { id: "44444444-4444-4444-8444-444444444444", name: "Linh" },
  required_voice: { id: "55555555-5555-4555-8555-555555555555", name: "Ava" }, refinement_note: "",
  review_submitted: true, review_withdrawn_at: null, core_question_count: 8, created_at: "2026-12-01T08:00:00Z",
};
const capacity = {
  interview_slot: 6, funded: true, price_per_slot: 1, cv_approvals: 3, consumed: 2, available_to_approve: 3,
  refundable: 4, posting_status: "closed", refunded: 4,
};
export default {
  name: "posting-capacity-card",
  path: `/recruiter/job-postings/${pid}`,
  viewport: { width: 1280, height: 900 },
  api(u) {
    if (u.pathname === `/job-postings/${pid}`) return posting;
    if (u.pathname === `/job-postings/${pid}/interview-capacity`) return capacity;
    if (u.pathname === `/job-postings/${pid}/applications`)
      return { items: [], pagination: { limit: 1, offset: 0, total: 4 } };
  },
  selector: "#interview-capacity",
};
