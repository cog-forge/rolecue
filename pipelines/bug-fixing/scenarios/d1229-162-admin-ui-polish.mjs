// Admin UI polish: "Admin workspace" sidebar subtitle, no yellow dots on clean Business Settings fields, formatted large numeric inputs.
const defaults = {
  practice_price_coins: 5,
  inventory_slot_price_coins: 5,
  interview_slot_price_coins: 20,
  marketplace_min_price_coins: 1,
  marketplace_max_price_coins: 1000000,
  core_questions: 5,
  follow_ups_per_question: 2,
  question_bank_size: 15,
  min_questions_per_topic: 5,
  abandoned_session_minutes: 30,
  stale_recording_grace_minutes: 15,
  reusable_question_bank_limit: 100,
  max_active_job_postings: 20,
  daily_ai_actions_limit: 100,
  clarifications_per_question: 2,
  clarifications_per_session: 5,
  adaptive_interview: true,
  voice_interrupt_enabled: false,
};

const bounds = Object.fromEntries(
  Object.entries(defaults)
    .filter(([, v]) => typeof v === "number")
    .map(([k]) => [k, { min: 1, max: 10000000 }]),
);

export default {
  name: "d1229-162-admin-ui-polish",
  path: "/admin/business-settings",
  viewport: { width: 1440, height: 900 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/job-postings/pending-count") return { count: 0 };
    if (u.pathname === "/admin/ai-costs/alerts") return [];
    if (u.pathname === "/admin/business-settings")
      return {
        version: 1,
        values: { ...defaults },
        defaults,
        bounds,
        updated_at: "2026-12-28T08:00:00Z",
        updated_by_name: "Admin",
      };
  },
};
