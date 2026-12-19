const iso = (d) => `2026-12-${String(d).padStart(2, "0")}T00:00:00Z`;
const summary = {
  environment: "production", from: "2026-12-01T00:00:00Z", to: "2026-12-19T08:00:00Z", generated_at: "2026-12-19T08:00:00Z",
  total_usd: "128.40", total_vnd: "3277000", previous: { from: "2026-11-01T00:00:00Z", to: "2026-11-19T08:00:00Z", total_usd: "96.10", has_data: true },
  counts: { calls: 4210, pending: 3, unknown: 0, missing_usage: 0, unpriced: 0 }, top_driver: { kind: "model", key: "gpt-realtime", delta_usd: "21.30" },
  fx: { vnd_per_usd: "25520", effective_at: "2026-12-01T00:00:00Z", source: "manual" }, mixed_fx: false, reconciled: { usd: "120.00", vnd: "3062400" },
};
const forecast = {
  state: "ok", as_of: "2026-12-19T08:00:00Z", month_total_usd: "128.40", today_usd: "9.50", hourly_rate_usd: "0.40", daily_rate_usd: "7.10", month_end_usd: "205.00",
  threshold_usd: "250.00", seconds_to_threshold: 1500000, unknown_calls: 0, at_least: false, month_total_vnd: "3277000", today_vnd: "242000", daily_rate_vnd: "181000",
  month_end_vnd: "5231000", threshold_vnd: "6380000",
};
const buckets = Array.from({ length: 19 }, (_, i) => ({ start: iso(i + 1), total_usd: String(3 + ((i * 5) % 9)), total_vnd: "100000", groups: [{ key: "azure", usd: String(2 + ((i * 3) % 6)) }, { key: "openai", usd: String(1 + ((i * 2) % 4)) }] }));
export default {
  name: "admin-ai-costs",
  path: "/admin/ai-costs",
  viewport: { width: 1280, height: 1000 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    const p = u.pathname.replace("/admin/ai-costs", "");
    if (p === "/summary") return summary;
    if (p === "/forecast") return forecast;
    if (p === "/series") return { buckets };
    if (p === "/threshold") return { usd: "250.00", vnd: "6380000", month_total_usd: "128.40", reached: false, history: [] };
    if (p === "/quotas") return [{ provider: "azure", meter: "speech", period: "day", limit: "100", used: "42", period_start: "2026-12-19T00:00:00Z" }];
    if (p === "/alerts") return [];
    if (p === "/breakdown") return { rows: [] };
  },
  selector: "main",
};
