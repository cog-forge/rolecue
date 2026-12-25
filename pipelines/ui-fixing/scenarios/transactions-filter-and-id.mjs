import { candidate, id, paged } from "./_batch-1216.mjs";
// A recruiter whose ledger is only top-ups: "All" and "Top-ups" listed the same rows, and a failed payment had no id to quote to an admin.
const u = id(1);
const tx = (n, amount, status, day, order) => ({
  id: id(n, "d"), from: "", to: u, amount, currency: "VND", description: `Deposit: ${amount === 19000 ? "Starter" : "Practice"} pack (${amount} VND)`,
  status, payos_order_code: order, created_at: `2026-12-${String(day).padStart(2, "0")}T11:39:00Z`,
});
const items = [tx(1, 59000, "success", 12, 8800490090), tx(2, 19000, "failed", 7, 8800490089), tx(3, 59000, "cancelled", 6, 8800490086)];
export default {
  name: "transactions-filter-and-id", path: "/billing", viewport: { width: 1100, height: 900 }, user: { ...candidate, id: u },
  api(url) {
    if (url.pathname === "/wallet") return { id: id(2), user_id: u, balance: 1190 };
    if (url.pathname === "/wallet/packages") return [];
    if (url.pathname === "/wallet/transactions") return paged(items);
  },
  selector: "main",
};
