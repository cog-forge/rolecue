import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight, Info } from "lucide-react";
import { routes } from "@/config/routes";
import { InformationArticles } from "./information-articles";
import { PublicPageShell } from "./public-page-shell";

export async function InformationPage({
  kind,
}: {
  kind: "pricing" | "privacy" | "terms";
}) {
  const t = await getTranslations("public.pages");
  const sectionIds =
    kind === "pricing"
      ? (["practice", "recruitment", "avatar"] as const)
      : kind === "privacy"
        ? ([
            "information",
            "practiceData",
            "recruitmentData",
            "access",
          ] as const)
        : (["account", "coins", "sessions", "responsibility"] as const);
  return (
    <PublicPageShell activeKind={kind}>
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <section className="grid gap-8 border-b border-(--rolecue-border) py-14 sm:py-24 lg:grid-cols-[1.2fr_0.8fr] lg:gap-20 lg:py-32">
          <div>
            <p className="mb-6 text-xs font-semibold tracking-[0.16em] text-(--rolecue-brand-blue) uppercase">
              RoleCue / {t(kind)}
            </p>
            <h1 className="max-w-3xl text-4xl leading-[1.06] font-semibold tracking-[-0.045em] text-(--rolecue-ink) sm:text-6xl lg:text-7xl">
              {t(`${kind}Title`)}
            </h1>
          </div>
          <div className="self-end">
            <p className="max-w-xl text-lg leading-8 text-(--rolecue-ink-muted)">
              {t(`${kind}Intro`)}
            </p>
            {kind !== "pricing" && (
              <div
                role="note"
                className="mt-6 flex items-start gap-3 rounded-xl border border-(--rolecue-border) border-l-2 border-l-(--rolecue-brand-blue) bg-(--rolecue-surface) p-4 text-sm leading-6 text-(--rolecue-ink-muted)"
              >
                <Info
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-(--rolecue-brand-blue)"
                />
                <p>{t("draftNotice")}</p>
              </div>
            )}
          </div>
        </section>
        {kind === "pricing" && (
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
        )}
        <section className="grid gap-10 py-14 sm:py-24 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-(--rolecue-brand-blue) uppercase tabular-nums">
              {kind === "pricing" ? "02" : "01"} / {t(`${kind}SectionLabel`)}
            </p>
            <h2 className="mt-4 max-w-sm text-3xl font-semibold tracking-tight text-(--rolecue-ink) sm:text-4xl">
              {t(`${kind}SectionTitle`)}
            </h2>
          </div>
          <div>
            <InformationArticles ids={sectionIds} />
          </div>
        </section>
      </div>
    </PublicPageShell>
  );
}
