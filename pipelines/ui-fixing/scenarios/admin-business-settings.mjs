const defaults = {
  practice_price_coins: 5, inventory_slot_price_coins: 1, interview_slot_price_coins: 5, marketplace_min_price_coins: 1,
  marketplace_max_price_coins: 1000000, core_questions: 8, follow_ups_per_question: 1, question_bank_size: 50,
  min_questions_per_topic: 5, abandoned_session_minutes: 15, stale_recording_grace_minutes: 5, reusable_question_bank_limit: 100,
  max_active_job_postings: 20, daily_ai_actions_limit: 100, clarifications_per_question: 2, clarifications_per_session: 8,
  adaptive_interview: true, voice_interrupt_enabled: false,
};
const range = (min, max) => ({ min, max });
const bounds = {
  practice_price_coins: range(0, 1000), inventory_slot_price_coins: range(1, 1000), interview_slot_price_coins: range(1, 1000),
  marketplace_min_price_coins: range(1, 1000000), marketplace_max_price_coins: range(1, 1000000), core_questions: range(1, 20),
  follow_ups_per_question: range(0, 3), question_bank_size: range(5, 100), min_questions_per_topic: range(5, 20),
  abandoned_session_minutes: range(1, 1440), stale_recording_grace_minutes: range(1, 60), reusable_question_bank_limit: range(1, 50000),
  max_active_job_postings: range(1, 1000), daily_ai_actions_limit: range(1, 100000), clarifications_per_question: range(0, 5),
  clarifications_per_session: range(0, 50),
};
export default {
  name: "admin-business-settings",
  path: "/admin/business-settings#settings-prices",
  viewport: { width: 1280, height: 900 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/business-settings")
      return { version: 0, values: defaults, defaults, bounds, updated_at: null, updated_by_name: "" };
  },
  selector: "main",
};
