import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { routes } from "@/config/routes";
import { PricingArticles } from "./pricing-articles";
import { PublicPageShell } from "./public-page-shell";

export async function PricingPage() {
  const t = await getTranslations("public.pages");
  return (
    <PublicPageShell activeKind="pricing">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <section className="grid gap-8 border-b border-(--rolecue-border) py-14 sm:py-24 lg:grid-cols-[1.2fr_0.8fr] lg:gap-20 lg:py-32">
          <div>
            <p className="mb-6 text-xs font-semibold tracking-[0.16em] text-(--rolecue-brand-blue) uppercase">
              RoleCue / {t("pricing")}
            </p>
            <h1 className="max-w-3xl text-4xl leading-[1.06] font-semibold tracking-[-0.045em] text-(--rolecue-ink) sm:text-6xl lg:text-7xl">
              {t("pricingTitle")}
            </h1>
          </div>
          <div className="self-end">
            <p className="max-w-xl text-lg leading-8 text-(--rolecue-ink-muted)">
              {t("pricingIntro")}
            </p>
          </div>
        </section>
        <section className="border-b border-(--rolecue-border) py-14 sm:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold tracking-[0.16em] text-(--rolecue-brand-blue) uppercase tabular-nums">
                01 / {t("catalogEyebrow")}
              </p>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight text-(--rolecue-ink) sm:text-4xl">
                {t("catalogTitle")}
              </h2>
            </div>
            <p className="max-w-md text-base leading-7 text-(--rolecue-ink-muted)">
              {t("catalogIntro")}
            </p>
          </div>
          <p className="py-8 text-(--rolecue-ink-muted)">
            {t("catalogSignIn")}
          </p>
          <Link
            href={routes.login}
            className="group inline-flex min-h-12 max-w-full cursor-pointer items-center gap-3 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-colors duration-(--duration-quick) hover:bg-primary/90 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(color:--ring) motion-reduce:transition-none"
          >
            {t("accountCta")}{" "}
            <ArrowRight
              aria-hidden="true"
              className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none"
            />
          </Link>
        </section>
        <section className="grid gap-10 py-14 sm:py-24 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-(--rolecue-brand-blue) uppercase tabular-nums">
              02 / {t("pricingSectionLabel")}
            </p>
            <h2 className="mt-4 max-w-sm text-3xl font-semibold tracking-tight text-(--rolecue-ink) sm:text-4xl">
              {t("pricingSectionTitle")}
            </h2>
          </div>
          <div>
            <PricingArticles />
          </div>
        </section>
      </div>
    </PublicPageShell>
  );
}
