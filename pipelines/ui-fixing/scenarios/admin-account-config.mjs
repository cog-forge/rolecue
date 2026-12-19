const uid = "6dd168ff-2110-4aa0-8bb0-2aeb6c319e6d";
const account = {
  id: uid, name: "Nguyễn Quốc Bảo", email: "bao.recruiter@gmail.com", image: null, role: "recruiter", is_locked: false, lock_reason: null, lock_expires_at: null,
  coin_balance: 1035, question_bank_active_count: 0, question_bank_limit: 100, question_bank_custom_limit: null, question_bank_default_limit: 100,
  active_job_postings_count: 0, max_active_job_postings_limit: 20, max_active_job_postings_custom: null, max_active_job_postings_default: 20,
  interview_slot_price_coins: 5, interview_slot_price_custom: null, interview_slot_price_default: 5, practice_price_coins: 5, practice_price_custom: null, practice_price_default: 5,
  daily_ai_actions_limit: 100, daily_ai_actions_custom: null, daily_ai_actions_default: 100, plan_tier: null,
  feature_flags: {}, has_custom_config: false, created_at: "2026-10-01T00:00:00Z", updated_at: null, email_verified: true,
};
export default {
  name: "admin-account-config",
  path: `/admin/users/${uid}?tab=config`,
  viewport: { width: 1280, height: 1100 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === `/admin/users/${uid}`) return account;
    if (u.pathname.startsWith(`/admin/users/${uid}/`)) return { items: [], total: 0, pagination: { limit: 20, offset: 0, total: 0 } };
  },
  selector: "main",
};
