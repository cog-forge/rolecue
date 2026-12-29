// Admin edits a field in Business Settings and sees a modified indicator dot on the tab
// and a confirmation dialog when clicking "Use defaults".
const defaults = {
  practice_price_coins: 5,
  inventory_slot_price_coins: 5,
  interview_slot_price_coins: 20,
  marketplace_min_price_coins: 1,
  marketplace_max_price_coins: 10000,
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
  early_stop_enabled: true,
  voice_interruption_enabled: true,
};

const bounds = Object.fromEntries(
  Object.entries(defaults)
    .filter(([, v]) => typeof v === "number")
    .map(([k]) => [k, { min: 1, max: 100000 }]),
);

export default {
  name: "d1229-142-admin-business-settings",
  path: "/admin/settings/business",
  viewport: { width: 1280, height: 900 },
  user: { role: "admin", full_name: "Ada Admin", email: "admin@example.com" },
  api(u) {
    if (u.pathname === "/admin/business-settings")
      return {
        version: 3,
        updated_at: "2026-12-20T09:00:00Z",
        updated_by: "Ada Admin",
        values: { ...defaults, practice_price_coins: 10 },
        defaults,
        bounds,
      };
  },
  async prepare(page) {
    const input = page.locator("#setting-practice_price_coins");
    await input.fill("12");
    await page.waitForTimeout(400);
  },
  selector: "main section",
};
