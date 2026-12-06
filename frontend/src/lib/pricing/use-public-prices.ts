"use client";

import { useQuery } from "@tanstack/react-query";
import {
  defaultPublicPrices,
  getPublicPrices,
  publicPricesKey,
  type PublicPrices,
} from "./public-prices";

// The live prices. The default prices stand in while they load and when the read fails, and a change an Admin
// saves shows up within the cache time or on the next window focus.
export function usePublicPricesState({
  enabled = true,
}: { enabled?: boolean } = {}): { prices: PublicPrices; settled: boolean } {
  const { data, isPending } = useQuery({
    queryKey: publicPricesKey,
    queryFn: ({ signal }) => getPublicPrices(signal),
    // A screen that does not charge (a resume, a recruitment interview) passes false and never asks.
    enabled,
    staleTime: 30_000,
  });
  // Settled once the live prices arrived or the read failed (the defaults then stand); a screen that does not
  // ask is settled from the start. A screen that decides whether to charge waits for it.
  return {
    prices: data ?? defaultPublicPrices,
    settled: !enabled || !isPending,
  };
}

export function usePublicPrices(
  options: { enabled?: boolean } = {},
): PublicPrices {
  return usePublicPricesState(options).prices;
}

// The values the price copy of the public pages fills in (ICU arguments of public.pages and the FAQ).
export type PriceCopyValues = {
  practice: number;
  interviewSlot: number;
  avatarSlot: number;
};

export function usePriceCopyValues(): PriceCopyValues {
  const prices = usePublicPrices();
  return {
    practice: prices.practice_coins,
    interviewSlot: prices.interview_slot_coins,
    avatarSlot: prices.avatar_slot_coins,
  };
}
