"use client";

import { useTranslations } from "next-intl";
import { usePriceCopyValues } from "@/lib/pricing/use-public-prices";

const articleIds = [
  "practice",
  "recruitment",
  "avatar",
  "bank",
  "market",
] as const;

// The numbered articles of the Pricing page. A client component because the coin prices in their copy are read
// live from the API instead of being typed into the translations.
export function PricingArticles() {
  const t = useTranslations("public.pages");
  const values = usePriceCopyValues();
  return (
    <>
      {articleIds.map((id, i) => (
        <article
          key={id}
          className="grid gap-3 border-t border-(--rolecue-border) py-7 sm:grid-cols-[3rem_1fr] sm:gap-5"
        >
          <span className="text-sm font-medium text-(--rolecue-brand-blue) tabular-nums">
            0{i + 1}
          </span>
          <div>
            <h3 className="text-xl font-semibold tracking-tight text-(--rolecue-ink) tabular-nums">
              {t(`${id}Title`, values)}
            </h3>
            <p className="mt-3 max-w-2xl text-base leading-7 text-(--rolecue-ink-muted)">
              {t(`${id}Body`, values)}
            </p>
          </div>
        </article>
      ))}
    </>
  );
}
