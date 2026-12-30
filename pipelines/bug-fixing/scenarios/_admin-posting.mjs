export const postingId = "33333333-3333-4333-8333-333333333333";
const reqs = [["Java", "programming_language", "required"], ["Spring Boot", "framework", "preferred"], ["PostgreSQL", "database", "required"], ["Docker", "tool", "required"], ["Git", "tool", "required"], ["Flyway", "tool", "preferred"]];
export const posting = {
  id: postingId, title: "Java Backend Engineer", status: "pending", reject_reason: null,
  recruiter: { id: "22222222-2222-4222-8222-222222222222", name: "Rec Ruiter", email: "rec@example.com" },
  location: "Ho Chi Minh City", employment_type: "Internship", salary_min: null, salary_max: null, salary_currency: "VND", interview_slot: null, interview_duration: 30,
  required_avatar: { id: "55555555-5555-4555-8555-555555555555", name: "Linh" }, required_voice: null,
  created_at: "2026-12-12T08:00:00Z", content_path: "https://files.example.com/jd/java.pdf", document_url: null, document_expires_at: null,
  raw_text: "Northstar Systems is seeking a curious Java Backend Engineer Intern.\n\nWhat you will do\n- Implement RESTful endpoints using Java and Spring Boot.\n- Write unit tests with JUnit 5 and Mockito.\n- Package services with Docker.",
  review_submitted: true, core_question_count: 20, company_name: "Northstar Systems", company_website: null, seniority_level: "intern",
  refinement_note: "Focus on fundamentals.", weights_configured: false,
  requirements: reqs.map(([name, target, type]) => ({ name, target, type })),
  evaluation: { configured: false, using_defaults: true, total: 100, weights: ["Technical Accuracy", "Communication Clarity", "Depth of Understanding"].map((name, i) => ({ metric_id: `66666666-6666-4666-8666-66666666666${i + 1}`, name, percentage: i === 0 ? 40 : 30 })) },
};
export function api(u) {
  if (u.pathname === `/admin/job-postings/${postingId}`) return posting;
}
