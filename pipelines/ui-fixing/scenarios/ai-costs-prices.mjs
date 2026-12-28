// AI Costs Settings -> Meter prices: clarify Price / unit labels & remove Recalculation history tab.
export default {
  name: "ai-costs-prices",
  path: "/admin/ai-costs?tab=settings#prices",
  viewport: { width: 1280, height: 1000 },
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
    if (p === "/prices") {
      return [
        { id: "11111111-1111-4111-8111-000000000001", provider: "azure_content_understanding", model: "video", meter: "contextualization_tokens", unit_size: 1000000, usd: "1.00", effective_from: "2026-01-01T00:00:00Z", by_name: "Admin", created_at: "2026-01-01T00:00:00Z" },
        { id: "11111111-1111-4111-8111-000000000002", provider: "azure_content_understanding", model: "video", meter: "video_seconds", unit_size: 3600, usd: "1.00", effective_from: "2026-01-01T00:00:00Z", by_name: "Admin", created_at: "2026-01-01T00:00:00Z" },
        { id: "11111111-1111-4111-8111-000000000003", provider: "azure_foundry", model: "gpt-5.4", meter: "input_tokens", unit_size: 1000000, usd: "2.50", effective_from: "2026-01-01T00:00:00Z", by_name: "Admin", created_at: "2026-01-01T00:00:00Z" },
        { id: "11111111-1111-4111-8111-000000000004", provider: "azure_speech", model: "neural-tts", meter: "characters", unit_size: 1000000, usd: "16.00", effective_from: "2026-01-01T00:00:00Z", by_name: "Admin", created_at: "2026-01-01T00:00:00Z" },
      ];
    }
  },
  selector: "main",
};
