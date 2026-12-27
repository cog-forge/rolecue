// AI Costs Economics tab: remove Voice and room health + remove Cost vs coins by plan tier.
export default {
  name: "ai-costs-economics",
  path: "/admin/ai-costs?tab=economics",
  viewport: { width: 1280, height: 1100 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    const p = u.pathname.replace("/admin/ai-costs", "");
    if (p === "/summary") {
      return {
        environment: "production",
        from: "2026-12-01T00:00:00Z",
        to: "2026-12-27T15:00:00Z",
        generated_at: "2026-12-27T15:00:00Z",
        total_usd: "15.60",
        total_vnd: "398156",
        previous: { from: "2026-11-01T00:00:00Z", to: "2026-11-27T15:00:00Z", total_usd: "0.84", has_data: true },
        counts: { calls: 100, pending: 0, unknown: 0, missing_usage: 0, unpriced: 0 },
        top_driver: null,
        fx: { vnd_per_usd: "25585", effective_at: "2026-12-19T11:54:00Z", source: "manual" },
        mixed_fx: false,
        reconciled: null,
      };
    }
    if (p === "/alerts") return [];
    if (u.pathname === "/admin/analytics/anomalies") return [];
    if (u.pathname === "/admin/analytics/voice-health") {
      return {
        window_days: 30,
        stt_failure_rate: 0.024,
        low_confidence_rate: 0.039,
        avg_retakes_per_session: 0.01,
        text_fallback_rate: 0,
        reconnect_rate: 0,
        nudge_rate: 0.02,
        by_voice: [],
      };
    }
    if (u.pathname === "/admin/analytics/unit-economics") {
      return {
        window_days: 30,
        by_interview_type: {
          practice: { sessions: 21, total_ai_cost_usd: "0.8564", avg_ai_cost_usd: "0.0408", unpriced_calls: 0 },
          recruitment: { sessions: 49, total_ai_cost_usd: "7.3606", avg_ai_cost_usd: "0.1502", unpriced_calls: 0 },
        },
        non_interview_ai_cost_usd: "5.8816",
        non_interview_unpriced_calls: 0,
        by_plan_tier: [
          { plan_tier: "standard", role: "recruiter", active_accounts: 18, coins_spent: 489, total_ai_cost_usd: "4.7713", usd_per_100_coins: "0.976" },
          { plan_tier: "growth", role: "recruiter", active_accounts: 1, coins_spent: 317, total_ai_cost_usd: "3.3941", usd_per_100_coins: "1.071" },
        ],
        top_inefficient_accounts: [
          { user_id: "11111111-1111-4111-8111-000000000001", name: "Nguyễn Quốc Bảo", email: "bao@rolecue.vn", role: "recruiter", plan_tier: "growth", coins_spent: 317, total_ai_cost_usd: "3.3941", usd_per_100_coins: "1.071" },
          { user_id: "11111111-1111-4111-8111-000000000002", name: "Đặng Hoài Nam", email: "nam@rolecue.vn", role: "candidate", plan_tier: "standard", coins_spent: 356, total_ai_cost_usd: "0.3187", usd_per_100_coins: "0.090" },
        ],
      };
    }
  },
  selector: "main",
};
