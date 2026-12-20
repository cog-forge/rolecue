import base from "./admin-ai-costs.mjs";
export default {
  ...base,
  name: "admin-ai-costs-reached",
  api(u, m, b, l) {
    const p = u.pathname.replace("/admin/ai-costs", "");
    if (p === "/threshold") return { usd: "100.00", vnd: "2552000", month_total_usd: "128.40", reached: true, history: [] };
    if (p === "/forecast") return { ...base.api(u, m, b, l), state: "reached", seconds_to_threshold: 0 };
    return base.api(u, m, b, l);
  },
};
