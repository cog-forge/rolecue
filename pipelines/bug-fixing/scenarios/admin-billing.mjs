const tx = (n, name, type, pkg, vnd, coins, status, ts) => ({
  id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`, from: "", to: "u", user_id: `user-${n}`, user_name: name, user_email: `${name.split(" ")[0].toLowerCase()}@example.com`,
  type, package_or_feature: pkg, paid_vnd: vnd, coin_amount: coins, amount: Math.abs(coins), currency: "VND", description: pkg,
  status, payos_order_code: type === "topup" ? 8800490000 + n : null, created_at: ts,
});
const items = [
  tx(1, "Alice Nguyen", "topup", "Starter pack", 19000, 100, "failed", "2026-12-08T11:39:00Z"),
  tx(2, "Alice Nguyen", "topup", "Standard pack", 50000, 300, "success", "2026-12-07T11:39:00Z"),
  tx(3, "Bao Recruiter", "spend", "Recruitment interview slot", 0, -5, "success", "2026-12-06T11:39:00Z"),
  tx(4, "Khang Tran", "spend", "Practice interview", 0, -5, "success", "2026-12-05T11:39:00Z"),
  tx(5, "Nam Dang", "topup", "Starter pack", 19000, 100, "pending", "2026-12-04T11:39:00Z"),
];
const summary = {
  total_revenue: 69000, net_revenue: 69000, successful_deposits: 2, success_count: 4, pending_count: 1, failed_count: 1, cancelled_count: 0,
  total_transactions: 6, average_deposit: 34500, unique_payers: 2, coins_sold: 400, coins_spent: 10, coins_refunded: 0, coins_net: 390, success_rate: 66.7,
  package_breakdown: [{ package_name: "Standard pack", revenue_vnd: 50000, deposit_count: 1, coins_sold: 300 }],
  feature_breakdown: [{ feature_name: "Practice interview", coins_spent: 5, spend_count: 1 }], schema_limitation: "",
};
export default {
  name: "admin-billing",
  path: "/admin/billing",
  viewport: { width: 1280, height: 1000 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/billing/summary") return summary;
    if (u.pathname === "/admin/billing/transactions") return { items, total: items.length, page: 1, page_size: 20, schema_limitation: "" };
  },
  selector: "main",
};
