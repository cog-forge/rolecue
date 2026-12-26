"use client";

import { useTranslations } from "next-intl";
import { usePublicPrices } from "@/lib/pricing/use-public-prices";
import { ticketSessions } from "../../lib/ticket";

/** A client component because the number of sessions follows the live practice price. */
export function TicketTitle() {
  const t = useTranslations("public.landing.ticket");
  const { sessions } = ticketSessions(usePublicPrices().practice_coins);
  return t("title", { count: sessions });
}
