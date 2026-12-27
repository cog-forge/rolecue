// Recruiter job posting detail: remove RecruiterGoalIntelligencePanel (Goals section for recruiter).
const postingId = "33333333-3333-4333-8333-000000000001";
const avatarId = "44444444-4444-4444-8444-444444444444";
const voiceId = "55555555-5555-4555-8555-555555555555";

export default {
  name: "remove-recruiter-goals",
  path: `/recruiter/job-postings/${postingId}`,
  viewport: { width: 1280, height: 1100 },
  api(u) {
    if (u.pathname === `/job-postings/${postingId}`) {
      return {
        id: postingId,
        title: "Senior Go Engineer",
        status: "open",
        reject_reason: null,
        raw_text: "Build reliable Go services.",
        has_document: false,
        seniority_level: "senior",
        requirements: [{ name: "Go", target: "programming_language", type: "required" }],
        location: "Ho Chi Minh City",
        employment_type: "Full-time",
        salary_min: 2000,
        salary_max: 3500,
        salary_currency: "USD",
        interview_duration: 30,
        target_question_count: 8,
        interview_slot: 5,
        required_avatar: { id: avatarId, name: "Linh" },
        required_voice: { id: voiceId, name: "Ava" },
        refinement_note: "",
        review_submitted: true,
        review_withdrawn_at: null,
        core_question_count: 8,
        created_at: "2026-12-10T08:00:00Z",
      };
    }
    if (u.pathname === `/job-postings/${postingId}/interview-capacity`) {
      return {
        interview_slot: 5,
        funded: true,
        price_per_slot: 1,
        cv_approvals: 2,
        consumed: 1,
        available_to_approve: 3,
        refundable: 4,
        posting_status: "open",
        refunded: null,
      };
    }
    if (u.pathname === `/job-postings/${postingId}/intelligence`) {
      return {
        job_posting_id: postingId,
        goal: {
          job_posting_id: postingId,
          target_hires: 2,
          target_fill_date: "2027-01-30",
          min_score_threshold: 75,
          effective_qualified: 5,
          effective_interviewed: 15,
          effective_applications: 38,
        },
        pacing: { status: "on_track", days_remaining: 34, actual_qualified: 2, target_qualified: 5 },
        funnel: { applications: 12, interview_eligible: 5, completed_count: 3, qualified: 2, qualification_rate: 0.67 },
        slot_forecast: { slots_purchased: true, total_slots: 5, remaining_slots: 4, estimated_slots_needed: 5, shortfall_slots: 0, used_qualification_rate: 0.67, using_default_rate: false },
        score_distribution: [78, 82, 65],
        question_health: [],
        suggestions: [],
      };
    }
    if (u.pathname === "/recruiter/applications") {
      return { items: [], pagination: { limit: 20, offset: 0, total: 0 } };
    }
  },
  selector: "main",
};
