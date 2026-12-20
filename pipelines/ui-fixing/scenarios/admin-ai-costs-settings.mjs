import base from "./admin-ai-costs.mjs";
const alerts = [{ id: "11111111-1111-4111-8111-111111111111", month: "2026-12-01T00:00:00Z", created_at: "2026-12-18T00:38:00Z", total_usd: "14.97", threshold_usd: "8.97", incomplete: true, withdrawn_at: null }];
export default {
  ...base,
  name: "admin-ai-costs-settings",
  path: "/admin/ai-costs?tab=settings",
  api(u, m, b, l) {
    const p = u.pathname.replace("/admin/ai-costs", "");
    if (p === "/threshold") return { usd: "8.97", vnd: "229497", month_total_usd: "14.97", reached: true, history: [{ at: "2026-12-08T00:38:00Z", from_usd: "0.86", to_usd: "8.97", by_name: "Admin" }] };
    if (p === "/alerts") return alerts;
    return base.api(u, m, b, l);
  },
};
