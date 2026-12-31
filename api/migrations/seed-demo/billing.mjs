import { id, day, hour } from "./core.mjs";
import { users, workspaces, edge, poolUsers } from "./accounts.mjs";
import { packages } from "./catalog.mjs";

// Catalog prices are written in VND (what PayOS collects); the database keeps them in USD cents, rounded up
// to whole dollars.
const VND_PER_USD = 25_585;
const cents = (vnd) => Math.ceil(vnd / VND_PER_USD) * 100;
const usd = (vnd) => `$${(cents(vnd) / 100).toFixed(2)}`;

export function billingFixtures(add, transaction, time) {
  for (const [name, coins, vnd, active] of packages) {
    add("coin_packages", {
      id: id("coin-package", name),
      name,
      price: cents(vnd),
      amount: coins,
      currency: "USD",
      description: `${coins} coins for RoleCue interviews and avatar features.`,
      is_active: active,
    });
  }
  // PayOS top-ups over about three months, so the revenue charts have a trend. Only final outcomes: a pending
  // order would be picked up by the reconcile job and asked about at PayOS (one fresh pending order is added below).
  let orderCode = 8800490000;
  const plan = [
    [88, "success"],
    [76, "success"],
    [63, "failed"],
    [61, "success"],
    [47, "success"],
    [40, "cancelled"],
    [33, "success"],
    [19, "success"],
    [9, "failed"],
    [4, "success"],
  ];
  const owners = [
    ...workspaces.filter((owner) => owner !== users.candidate[4]),
    edge.hoa.candidate,
    edge.hoa.recruiter,
    edge.linh.candidate,
    edge.linh.recruiter,
    ...poolUsers.candidate,
    ...poolUsers.recruiter,
  ];
  for (const [i, owner] of owners.entries()) {
    // Core accounts get the full history; the others two or three orders, so the totals stay readable.
    const orders = workspaces.includes(owner) ? plan : plan.filter((_, order) => (order + i) % 4 === 0);
    for (const [order, [daysAgo, status]] of orders.entries()) {
      const [name, coins, vnd] = packages[(i + order) % 4];
      transaction(
        `topup/${owner.id}/${order}`,
        "system",
        owner.id,
        coins,
        `Deposit: ${name} (${usd(vnd)})`,
        time(-(daysAgo + (i % 3)) * day - (i % 7) * hour),
        {
          currency: "USD",
          status,
          orderCode: String(++orderCode),
          expectedVnd: vnd,
          priceUsdCents: cents(vnd),
        },
      );
    }
  }
  // One checkout still waiting for payment, so the wallet shows a pending top-up and its resume prompt. It is
  // fresh and left to its webhook; the reconcile job only asks PayOS about orders older than a few minutes.
  const [pendingName, pendingCoins, pendingVnd] = packages[1];
  transaction(
    `topup/${users.candidate[0].id}/pending`,
    "system",
    users.candidate[0].id,
    pendingCoins,
    `Deposit: ${pendingName} (${usd(pendingVnd)})`,
    time(-2 * 60_000),
    {
      currency: "USD",
      status: "pending",
      orderCode: String(++orderCode),
      expectedVnd: pendingVnd,
      priceUsdCents: cents(pendingVnd),
    },
  );
}
