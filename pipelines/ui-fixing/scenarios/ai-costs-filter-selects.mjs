import base from "./admin-ai-costs.mjs";
// Analysis tab: Provider, Model and Task were free-text boxes with no hint of what to type.
export default {
  ...base, name: "ai-costs-filter-selects", path: "/admin/ai-costs?tab=analysis", viewport: { width: 1280, height: 900 },
  api(u) {
    const p = u.pathname.replace("/admin/ai-costs", "");
    if (p === "/calls") return { items: [], total: 0, page: 1, page_size: 20 };
    if (p === "/breakdown") {
      const g = u.searchParams.get("group_by");
      const keys = g === "provider" ? ["azure", "openai"] : g === "model" ? ["gpt-realtime", "gpt-4.1-mini"] : g === "task" ? ["question_bank", "interview_turn", "report"] : [];
      return { rows: keys.map((key) => ({ key, calls: 10, usd: "1.00", vnd: "25000", quantity: null, meter: null, unknown: 0, unpriced: 0 })) };
    }
    return base.api(u);
  },
  selector: "main",
};
