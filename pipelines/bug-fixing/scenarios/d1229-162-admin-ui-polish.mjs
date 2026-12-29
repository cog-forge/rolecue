// Admin UI polish: "Admin workspace" sidebar subtitle, no yellow dots on clean Business Settings fields, formatted VND inputs.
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
        values: {
          vnd_per_coin: 1000,
          practice_interview_coins: 10,
          recruitment_slot_coins: 20,
          avatar_slot_coins: 100,
          question_bank_capacity_coins: 100,
          question_bank_capacity_questions: 100,
          question_bank_default_max_active: 100,
          question_bank_grace_days: 14,
          question_bank_purge_days: 30,
          max_topup_vnd: 1000000,
        },
        defaults: {
          vnd_per_coin: 1000,
          practice_interview_coins: 10,
          recruitment_slot_coins: 20,
          avatar_slot_coins: 100,
          question_bank_capacity_coins: 100,
          question_bank_capacity_questions: 100,
          question_bank_default_max_active: 100,
          question_bank_grace_days: 14,
          question_bank_purge_days: 30,
          max_topup_vnd: 1000000,
        },
        bounds: {
          vnd_per_coin: { min: 100, max: 100000 },
          max_topup_vnd: { min: 10000, max: 50000000 },
        },
        updated_at: "2026-12-28T08:00:00Z",
        updated_by_name: "Admin",
      };
  },
};
