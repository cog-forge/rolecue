/**
 * The smallest coin pack, shown as the ticket on the landing. The live catalogue needs a signed-in user, so these two
 * numbers are kept here: change them together with the "Starter" pack.
 */
export const STARTER_PACK = { coins: 20, priceUsdCents: 74 } as const;

const MOST_STUBS = 6;

/** How many practice sessions the pack pays for, and how many stubs the ticket has room to show. */
export function ticketSessions(
  practiceCoins: number,
  coins = STARTER_PACK.coins,
) {
  // Practice can be free: then the pack has no number of sessions to print.
  const sessions = practiceCoins > 0 ? Math.floor(coins / practiceCoins) : 0;
  return { sessions, stubs: Math.min(sessions, MOST_STUBS) };
}
