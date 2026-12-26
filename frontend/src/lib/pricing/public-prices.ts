import { z } from "zod";
import { apiClient } from "@/lib/api/client";

// GET /public/pricing: what users are charged and the range a marketplace seller may price within. It needs
// no sign-in, so the public pages and the signed-in product read the same numbers the API charges.
export const publicPricesSchema = z.object({
  practice_coins: z.number().int().nonnegative(),
  interview_slot_coins: z.number().int().positive(),
  avatar_slot_coins: z.number().int().positive(),
  marketplace_min_coins: z.number().int().positive(),
  marketplace_max_coins: z.number().int().positive(),
});
export type PublicPrices = z.infer<typeof publicPricesSchema>;

const envelopeSchema = z.object({
  success: z.literal(true),
  data: publicPricesSchema,
});

// The prices of a new installation (migration 000091 sets a slot to the practice price). Shown until the live
// prices load, and if they never do, so a screen never prints a blank where a price belongs. The API enforces
// the real price either way.
export const defaultPublicPrices: PublicPrices = {
  practice_coins: 5,
  interview_slot_coins: 5,
  avatar_slot_coins: 1,
  marketplace_min_coins: 1,
  marketplace_max_coins: 1_000_000,
};

export const publicPricesKey = ["public-pricing"] as const;

export async function getPublicPrices(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/public/pricing", { signal });
  return envelopeSchema.parse(response.data).data;
}
