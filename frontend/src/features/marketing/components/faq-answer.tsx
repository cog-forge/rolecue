"use client";

import { useTranslations } from "next-intl";
import { usePriceCopyValues } from "@/lib/pricing/use-public-prices";

// One FAQ answer. A client component because an answer can quote a coin price, which is read live from the API.
export function FaqAnswer({ id }: { id: string }) {
  const t = useTranslations("public.landing.faq");
  const values = usePriceCopyValues();
  return <>{t(`items.${id}.answer` as "items.free.answer", values)}</>;
}
