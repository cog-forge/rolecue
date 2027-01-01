import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { RoleCueMark } from "@/components/brand/rolecue-mark";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { PublicHeaderAccountButton } from "./public-account-cta";
import { PublicHeaderMenu } from "./public-header-menu";

const focusRing =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(color:--ring)";

export async function PublicPageShell({
  children,
  activeKind,
}: {
  children: React.ReactNode;
  activeKind?: "pricing" | "privacy" | "terms" | "postingPolicy";
}) {
  const t = await getTranslations("public.pages");
  const common = await getTranslations("common");
  const links = [
    ["pricing", routes.pricing, t("pricing")],
    ["privacy", routes.privacy, t("privacy")],
    ["terms", routes.terms, t("terms")],
    ["postingPolicy", routes.postingPolicy, t("postingPolicy")],
  ] as const;
  return (
    <div
      data-rolecue-theme="light"
      className="min-h-screen overflow-x-clip bg-(--rolecue-canvas) text-(--rolecue-ink)"
    >
      <a
        href="#main-content"
        className={cn(
          focusRing,
          "sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-(--rolecue-ink) focus:p-3 focus:text-(--rolecue-on-primary)",
        )}
      >
        {common("skipToContent")}
      </a>
      {/* Sticky, so the other pages stay one click away from anywhere in a long policy. globals.css sets the
          height and keeps anchors and sticky titles clear of it. */}
      <header
        data-slot="public-header"
        className="sticky top-0 z-30 h-(--workspace-header-height) border-b border-(--rolecue-border) bg-(--rolecue-canvas)"
      >
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link
            href={routes.home}
            className={cn(
              focusRing,
              "flex min-h-11 items-center gap-2 rounded-md text-xl font-bold tracking-tight text-(--rolecue-ink)",
            )}
          >
            <RoleCueMark alt="" className="size-9 object-contain" />
            RoleCue
          </Link>
          <nav
            aria-label={t("navigation")}
            className="flex items-center gap-x-2 text-sm font-medium lg:gap-x-7"
          >
            {links.map(([kind, href, label]) => {
              const isActive = activeKind === kind;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    focusRing,
                    "hidden min-h-11 items-center rounded-sm whitespace-nowrap transition-[color,transform] duration-(--duration-quick) ease-(--ease-smooth-out) hover:text-(--rolecue-brand-blue) motion-safe:active:scale-[0.98] motion-reduce:transition-none lg:inline-flex",
                    isActive
                      ? "font-semibold text-(--rolecue-brand-blue)"
                      : "text-(--rolecue-ink-muted)",
                  )}
                >
                  {label}
                </Link>
              );
            })}
            <LanguageSwitcher />
            <PublicHeaderAccountButton className="whitespace-nowrap max-sm:hidden" />
            <PublicHeaderMenu
              links={links.map(([kind, href, label]) => ({
                href,
                label,
                isActive: activeKind === kind,
              }))}
            />
          </nav>
        </div>
      </header>
      <main
        id="main-content"
        className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-250"
      >
        {children}
      </main>
      <footer className="border-t border-(--rolecue-border)">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-(--rolecue-ink-muted) sm:px-8">
          <span>© 2026 RoleCue</span>
          <nav
            aria-label={t("footerNavigation")}
            className="flex flex-wrap gap-x-6"
          >
            {links.map(([kind, href, label]) => {
              const isActive = activeKind === kind;
              return (
                <Link
                  key={href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    focusRing,
                    "inline-flex min-h-11 items-center rounded-sm transition-colors duration-(--duration-quick) hover:text-(--rolecue-brand-blue) motion-reduce:transition-none",
                    isActive && "font-semibold text-(--rolecue-brand-blue)",
                  )}
                  href={href}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
      </footer>
    </div>
  );
}
