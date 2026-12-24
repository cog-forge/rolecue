import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiClient } from "@/lib/api/client";
import { defaultPublicPrices } from "@/lib/pricing/public-prices";

// GET /interviews/practice-price: what a practice session the signed-in Candidate starts now costs them, an
// own price an Admin set for the account included. POST /interviews debits this amount, so the setup screen
// shows it rather than the public price (U24: an account priced at 0 was shown the public 5 xu).
const practicePriceSchema = z.object({
  practice_coins: z.number().int().nonnegative(),
});

const envelopeSchema = z.object({
  success: z.literal(true),
  data: practicePriceSchema,
});

export const practicePriceKeys = {
  detail: (userId: string) => ["practice-price", userId] as const,
};

export async function getPracticePrice(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/interviews/practice-price", {
    signal,
  });
  return envelopeSchema.parse(response.data).data.practice_coins;
}

// The Candidate's practice price. While it loads nothing is decided; if the read fails the default price
// stands, as the public price did before, and the API charges the real price either way.
export function usePracticePriceState({
  userId,
  enabled = true,
}: {
  userId: string;
  enabled?: boolean;
}): { coins: number; settled: boolean } {
  const { data, isPending } = useQuery({
    queryKey: practicePriceKeys.detail(userId),
    queryFn: ({ signal }) => getPracticePrice(signal),
    // A screen that does not charge (a resume, a recruitment interview) passes false and never asks.
    enabled,
    // An Admin can change the price at any time; it decides whether Start asks for the wallet.
    staleTime: 0,
    refetchOnMount: "always",
  });
  return {
    coins: data ?? defaultPublicPrices.practice_coins,
    settled: !enabled || !isPending,
  };
}
