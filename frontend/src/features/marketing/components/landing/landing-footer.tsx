import Link from "next/link";
import { useTranslations } from "next-intl";
import { site } from "@/config/site";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import {
  hugeText,
  landingContainer,
  landingFocus,
} from "../rolecue-landing-styles";

export function LandingFooter() {
  const t = useTranslations("public.pages");
  const links = [
    [routes.pricing, t("pricing")],
    [routes.privacy, t("privacy")],
    [routes.terms, t("terms")],
    [routes.postingPolicy, t("postingPolicy")],
  ] as const;
  return (
    <footer className="overflow-hidden bg-(--landing-footer) text-white">
      <div
        className={cn(
          landingContainer,
          "flex flex-wrap items-center justify-between gap-x-7 gap-y-2 pt-5",
        )}
      >
        <span>© 2026 {site.name}</span>
        <nav
          aria-label={t("footerNavigation")}
          className="flex flex-wrap gap-x-7"
        >
          {links.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className={cn(
                landingFocus,
                "inline-flex min-h-11 items-center rounded-sm underline-offset-4 hover:underline focus-visible:outline-white",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
      <div
        aria-hidden="true"
        className={cn(
          "mt-6 mb-[-0.13em] ml-[-0.03em] text-[clamp(90px,24.5vw,400px)] whitespace-nowrap text-(--landing-footer-mark) select-none",
          hugeText,
          "normal-case",
        )}
      >
        {site.name}.
      </div>
    </footer>
  );
}
