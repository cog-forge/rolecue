import { id, day } from "./core.mjs";
import { users, workspaces } from "./accounts.mjs";
import { packages } from "./catalog.mjs";

export function billingFixtures(add, transaction, time) {
  for (const [name, coins, vnd, active] of packages) {
    add("coin_packages", {
      id: id("coin-package", name),
      name,
      price: vnd,
      amount: coins,
      currency: "VND",
      description: `${coins} coins for RoleCue interviews and avatar features.`,
      is_active: active,
    });
  }
  let orderCode = 8800490000;
  for (const [i, owner] of workspaces.entries()) {
    if (owner === users.candidate[4]) continue;
    const outcomes = [
      "success",
      "success",
      "success",
      "success",
      "failed",
      "cancelled",
      "pending",
    ];
    for (const [order, status] of outcomes.entries()) {
      const [name, coins, vnd] =
        packages[order < 4 ? ((i + order) % 3) + 1 : order % 3];
      transaction(
        `topup/${owner.id}/${order}`,
        "system",
        owner.id,
        coins,
        `Deposit: ${name} (${vnd} VND)`,
        time(-(41 - order * 6 + (i % 3)) * day),
        {
          currency: "VND",
          status,
          orderCode: String(++orderCode),
        },
      );
    }
  }
}
