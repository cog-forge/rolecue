// Coin packages are priced in US dollars (they used to show VND).
const pack = (n, name, vnd, cents, coins) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  name,
  price_vnd: vnd,
  price_usd_cents: cents,
  description: `${coins} coins for RoleCue interviews and avatar features.`,
  coin_amount: coins,
  currency: "USD",
  is_active: true,
});

export default {
  name: "d1229-089-usd-packages",
  path: "/billing",
  viewport: { width: 1280, height: 860 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === "/wallet")
      return { id: "w", user_id: "u", balance: 120 };
    if (u.pathname === "/wallet/packages")
      return [
        pack(1, "Starter", 19000, 74, 20),
        pack(2, "Practice", 59000, 231, 70),
        pack(3, "Team", 149000, 582, 200),
      ];
    if (u.pathname === "/wallet/transactions")
      return { items: [], pagination: { page: 1, page_size: 20, total: 0 } };
  },
  async prepare(page) {
    await page
      .getByRole("button", { name: /add coins/i })
      .first()
      .click();
    await page.waitForTimeout(1200);
  },
  selector: "[role='dialog']",
};
