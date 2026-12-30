import { candidate, id } from "./_batch-1216.mjs";

const packages = [
  {
    id: id(1, "b"),
    name: "Starter",
    coin_amount: 20,
    price_vnd: 19000,
    is_active: true,
  },
  {
    id: id(2, "b"),
    name: "Practice",
    coin_amount: 65,
    price_vnd: 59000,
    is_active: true,
  },
  {
    id: id(3, "b"),
    name: "Team",
    coin_amount: 180,
    price_vnd: 149000,
    is_active: true,
  },
  {
    id: id(4, "b"),
    name: "Studio",
    coin_amount: 420,
    price_vnd: 299000,
    is_active: true,
  },
];

export default {
  name: "d1229-072-add-coins-header",
  path: "/billing",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(u) {
    if (u.pathname === "/wallet")
      return { id: "w-1", user_id: candidate.id, balance: 1181 };
    if (u.pathname === "/wallet/packages") return packages;
    if (u.pathname === "/wallet/transactions")
      return { items: [], pagination: { limit: 20, offset: 0, total: 0 } };
  },
  async prepare(page) {
    await page.getByRole("button", { name: /Buy coins$/ }).click();
    await page.getByRole("dialog", { name: "Add coins" }).waitFor();
  },
  selector: '[role="dialog"]',
};
