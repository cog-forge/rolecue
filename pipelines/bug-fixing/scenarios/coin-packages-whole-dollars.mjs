// The Add coins popup: whole dollar prices, a note about VND, and packages in one row.
import { candidate, paged, wallet } from "./_batch-1216.mjs";
const pack = (n, name, coins, cents) => ({ id: `88888888-0000-4000-8000-00000000000${n}`, name, coin_amount: coins, price_usd_cents: cents, currency: "USD", description: "", is_active: true });
export default {
  name: "coin-packages-whole-dollars",
  path: "/billing",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(u, m, b, label) {
    const before = label === "before";
    if (u.pathname === "/wallet") return wallet;
    if (u.pathname === "/wallet/packages")
      return [pack(1, "Starter", 20, before ? 74 : 100), pack(2, "Practice", 65, before ? 231 : 300), pack(3, "Team", 180, before ? 582 : 600), pack(4, "Studio", 420, before ? 1169 : 1200)];
    if (u.pathname === "/wallet/transactions") return paged([]);
    return undefined;
  },
  async prepare(page) {
    await page.getByRole("button", { name: /add coins|buy coins/i }).first().click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(1200);
  },
  selector: "[role=dialog]",
};
