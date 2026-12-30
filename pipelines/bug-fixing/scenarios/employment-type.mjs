import { candidate, id } from "./_batch-1216.mjs";
const posting = {
  id: id(1, "d"), title: "Platform Engineer at Mekong Labs", company_name: "Mekong Labs", company_website: null, location: "Đà Nẵng",
  employment_type: "full_time", salary_min: 25500000, salary_max: 40500000, salary_currency: "VND", seniority_level: "mid", interview_duration: 30,
  created_at: "2026-11-29T08:00:00Z", description: "Own the delivery platform.", raw_text: "Own the delivery platform.",
  requirements: [{ name: "Docker", type: "required", target: "tool" }, { name: "Terraform", type: "required", target: "tool" }],
  already_applied: false, application_id: null,
};
export default {
  name: "employment-type",
  path: `/jobs/${posting.id}`,
  viewport: { width: 1280, height: 760 },
  user: candidate,
  api(u) {
    if (u.pathname === `/job-board/${posting.id}`) return posting;
  },
};
