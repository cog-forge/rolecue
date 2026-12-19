import { candidate, id } from "./_batch-1216.mjs";
const tx = (n, from, to, amount, description, status, day, order = null) => ({
  id: id(n, "d"), from, to, amount, currency: order ? "VND" : "COIN", description, status, payos_order_code: order, created_at: `2026-12-${String(day).padStart(2, "0")}T11:39:00Z`,
});
const u = id(1);
const items = [
  tx(1, "", u, 19000, "Deposit: Starter pack (19000 VND)", "failed", 8, 8800490007),
  tx(2, u, "", 14, "Marketplace purchase: Nam Studio · Product engineering lead", "success", 8),
  tx(3, u, "", 2, "Purchase avatar slots", "success", 6),
  tx(4, u, "", 5, "Practice interview", "success", 4),
  tx(5, u, "", 5, "Practice interview", "success", 3),
  tx(6, "", u, 100, "Deposit: Starter pack (19000 VND)", "success", 2, 8800490002),
];
export default {
  name: "candidate-coin-activity",
  path: "/billing",
  viewport: { width: 1280, height: 1000 },
  user: { ...candidate, id: u },
  api(url) {
    if (url.pathname === "/wallet") return { id: id(2), user_id: u, balance: 1040 };
    if (url.pathname === "/wallet/packages") return [];
    if (url.pathname === "/wallet/transactions") return { items, total: items.length, page: 1, page_size: 20 };
  },
  selector: "main",
};
