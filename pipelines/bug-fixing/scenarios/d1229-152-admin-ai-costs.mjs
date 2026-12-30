// Admin AI Costs: UTC timestamps match labels, VND uses dot separators, FX hints explain recorded vs forecast VND, and provider/task/meter keys use friendly labels.
const iso = (d) => `2026-12-${String(d).padStart(2, "0")}T00:00:00Z`;
const summary = {
  environment: "production",
  from: "2026-12-01T00:00:00Z",
  to: "2026-12-29T00:19:00Z",
  generated_at: "2026-12-29T00:19:00Z",
  total_usd: "15.25",
  total_vnd: "389189",
  previous: {
    from: "2026-11-01T00:00:00Z",
    to: "2026-11-29T00:00:00Z",
    total_usd: "1.35",
    has_data: true,
  },
  counts: {
    calls: 1811,
    pending: 0,
    unknown: 0,
    missing_usage: 0,
    unpriced: 0,
  },
  top_driver: { kind: "task", key: "video_analysis", delta_usd: "6.70" },
  fx: {
    vnd_per_usd: "25584",
    effective_at: "2026-12-29T00:00:00Z",
    source: "manual",
  },
  mixed_fx: true,
  reconciled: null,
};
const forecast = {
  state: "reached",
  as_of: "2026-12-29T00:19:00Z",
  month_total_usd: "15.25",
  today_usd: "0.00",
  hourly_rate_usd: "0.00",
  daily_rate_usd: "0.00",
  month_end_usd: "15.25",
  threshold_usd: "9.11",
  seconds_to_threshold: 0,
  unknown_calls: 0,
  at_least: false,
  month_total_vnd: "389189",
  today_vnd: "0",
  daily_rate_vnd: "0",
  month_end_vnd: "390155",
  threshold_vnd: "233079",
};
const buckets = Array.from({ length: 10 }, (_, i) => ({
  start: iso(i + 1),
  total_usd: String((i + 1) * 0.5),
  total_vnd: String((i + 1) * 12760),
  groups: [{ key: "azure_foundry", usd: String((i + 1) * 0.5) }],
}));

export default {
  name: "d1229-152-admin-ai-costs",
  path: "/admin/ai-costs?tab=analysis",
  viewport: { width: 1280, height: 1000 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    const p = u.pathname.replace("/admin/ai-costs", "");
    if (p === "/summary") return summary;
    if (p === "/forecast") return forecast;
    if (p === "/series") return { buckets };
    if (p === "/threshold")
      return {
        usd: "9.11",
        vnd: "233079",
        month_total_usd: "15.25",
        reached: true,
        history: [],
      };
    if (p === "/quotas")
      return [
        {
          provider: "azure_speech",
          meter: "audio_seconds",
          period: "month",
          limit: "18000",
          used: "2160",
          period_start: "2026-12-01T00:00:00Z",
        },
      ];
    if (p === "/alerts") return [];
    if (p === "/breakdown")
      return {
        group_by: u.searchParams.get("group_by") ?? "provider",
        rows: [
          {
            key: "azure_foundry",
            usd: "7.54",
            vnd: "192420",
            calls: 328,
            unknown: 0,
            unpriced: 0,
            quantity: "0",
            meter: null,
          },
          {
            key: "azure_speech",
            usd: "0.93",
            vnd: "23733",
            calls: 856,
            unknown: 0,
            unpriced: 0,
            quantity: "0",
            meter: null,
          },
        ],
      };
    if (p === "/calls")
      return {
        page: 1,
        page_size: 25,
        total: 2,
        items: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            operation_id: "a4f979d6-0945-4c39-8d43-1b2682c1fd41",
            provider: "azure_speech",
            model: "neural",
            task: "tts_interviewer",
            interview_id: null,
            region: "southeastasia",
            sent_at: "2026-12-28T14:43:00Z",
            finished_at: "2026-12-28T14:43:01Z",
            status: "succeeded",
            reason: "",
            cost_usd: "0.002",
            cost_vnd: "51",
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            operation_id: "f09cb4c3-c61d-4c67-9a3f-638c39b98bf6",
            provider: "gemini",
            model: "gemini-2.5-flash",
            task: "draft_check",
            interview_id: null,
            region: "global",
            sent_at: "2026-12-28T14:40:00Z",
            finished_at: "2026-12-28T14:40:02Z",
            status: "unpriced",
            reason: "",
            cost_usd: null,
            cost_vnd: null,
          },
        ],
      };
  },
  selector: "main",
};
