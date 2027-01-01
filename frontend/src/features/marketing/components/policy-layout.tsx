import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { formatDate } from "@/lib/i18n/formatters";
import { cn } from "@/lib/utils";

// What the Terms, the Privacy Policy and the Job Posting Policy share, so the three read as one set.
export const policySectionClass =
  "grid gap-8 border-b border-(--rolecue-border) py-14 last:border-b-0 sm:py-20 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20";
/** The title column: it stays in view beside a section that is longer than the screen. */
export const policySectionAsideClass =
  "lg:sticky lg:top-header-10 lg:self-start";
export const policySectionTitleClass =
  "text-3xl font-semibold tracking-tight text-balance text-(--rolecue-ink) sm:text-4xl";
export const policyLinkClass =
  "rounded-sm text-(--rolecue-brand-blue) underline underline-offset-4 hover:decoration-2 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(color:--ring)";

export function PolicyHeader({
  name,
  title,
  intro,
  version,
  effectiveDate,
  links,
}: {
  name: string;
  title: string;
  intro: string;
  version: string;
  effectiveDate: string;
  links: { anchor: string; text: string }[];
}) {
  const t = useTranslations("public.policy");
  const locale = useLocale();
  return (
    <section className="grid gap-8 border-b border-(--rolecue-border) py-14 sm:py-24 lg:grid-cols-[1.2fr_0.8fr] lg:gap-20">
      <div>
        <p className="mb-6 text-xs font-semibold tracking-[0.16em] text-(--rolecue-brand-blue) uppercase">
          RoleCue / {name}
        </p>
        <h1 className="max-w-3xl text-4xl leading-[1.06] font-semibold tracking-[-0.045em] text-balance text-(--rolecue-ink) sm:text-6xl lg:text-7xl">
          {title}
        </h1>
      </div>
      <div className="self-end">
        <p className="max-w-xl text-lg leading-8 text-(--rolecue-ink-muted)">
          {intro}
        </p>
        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4 text-sm">
          <div>
            <dt className="text-(--rolecue-ink-muted)">{t("version")}</dt>
            <dd className="mt-1 text-base font-semibold text-(--rolecue-ink) tabular-nums">
              {version}
            </dd>
          </div>
          <div>
            <dt className="text-(--rolecue-ink-muted)">{t("effective")}</dt>
            <dd className="mt-1 text-base font-semibold text-(--rolecue-ink) tabular-nums">
              <time dateTime={effectiveDate}>
                {formatDate(effectiveDate, locale)}
              </time>
            </dd>
          </div>
        </dl>
        <nav aria-label={t("onThisPage")} className="mt-6">
          <ul className="flex flex-wrap gap-x-6 text-sm font-medium">
            {links.map(({ anchor, text }) => (
              <li key={anchor}>
                <Link
                  href={`#${anchor}`}
                  className={cn(
                    policyLinkClass,
                    "inline-flex min-h-11 items-center",
                  )}
                >
                  {text}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </section>
  );
}
