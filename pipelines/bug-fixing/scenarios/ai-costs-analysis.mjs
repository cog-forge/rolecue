// AI Costs Analysis tab: Task as searchable input, condensed spend card, no Data completeness / FxNote / Data gaps unknown.
const iso = (d) => `2026-12-${String(d).padStart(2, "0")}T00:00:00Z`;
const summary = {
  environment: "production",
  from: "2026-12-01T00:00:00Z",
  to: "2026-12-27T15:00:00Z",
  generated_at: "2026-12-27T15:00:00Z",
  total_usd: "15.60",
  total_vnd: "398156",
  previous: { from: "2026-11-01T00:00:00Z", to: "2026-11-27T15:00:00Z", total_usd: "0.84", has_data: true },
  counts: { calls: 1862, pending: 0, unknown: 25, missing_usage: 21, unpriced: 0 },
  top_driver: { kind: "task", key: "video_analysis", delta_usd: "6.70" },
  fx: { vnd_per_usd: "25585", effective_at: "2026-12-19T11:54:00Z", source: "Vietcombank sell rate" },
  mixed_fx: true,
  reconciled: null,
};
const breakdownRows = [
  { key: "azure_foundry", usd: "7.86", vnd: "201098", calls: 378, unknown: 12, unpriced: 0, quantity: null, meter: null },
  { key: "azure_content_understanding", usd: "6.70", vnd: "171420", calls: 30, unknown: 0, unpriced: 0, quantity: null, meter: null },
  { key: "azure_speech", usd: "0.92", vnd: "23538", calls: 862, unknown: 22, unpriced: 0, quantity: null, meter: null },
  { key: "groq", usd: "0.08", vnd: "2047", calls: 476, unknown: 8, unpriced: 0, quantity: null, meter: null },
];
const buckets = Array.from({ length: 19 }, (_, i) => ({
  start: iso(i + 1),
  total_usd: String(0.5 + (i % 4) * 0.4),
  total_vnd: "20000",
  groups: [{ key: "azure_foundry", usd: "0.4" }],
}));
export default {
  name: "ai-costs-analysis",
  path: "/admin/ai-costs?tab=analysis",
  viewport: { width: 1280, height: 1400 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    const p = u.pathname.replace("/admin/ai-costs", "");
    if (p === "/summary") return summary;
    if (p === "/series") return { buckets };
    if (p === "/breakdown") return { rows: breakdownRows };
    if (p === "/calls") return { items: [], total: 0, page: 1, page_size: 25 };
    if (p === "/alerts") return [];
  },
  selector: "main",
};
