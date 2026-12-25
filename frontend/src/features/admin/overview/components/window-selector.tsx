"use client";

import type { MouseEvent } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { overviewDays, type OverviewDays } from "../schemas/overview-schema";
import { overviewSearch } from "../utils/overview-days";

function modified(event: MouseEvent) {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

// Real links (open in new tab still works); a plain click swaps the window without a reload.
export function WindowSelector({ days }: { days: OverviewDays }) {
  const t = useTranslations("admin.overview.window");
  return (
    <nav aria-label={t("label")}>
      <ul className="flex flex-wrap gap-2">
        {overviewDays.map((option) => {
          const active = option === days;
          const href = `${routes.admin.dashboard}${overviewSearch(option)}`;
          return (
            <li key={option}>
              <Link
                href={href}
                scroll={false}
                aria-label={t("option", { days: option })}
                aria-current={active ? "page" : undefined}
                onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                  if (event.defaultPrevented || modified(event)) return;
                  event.preventDefault();
                  window.history.pushState(null, "", href);
                }}
                className={cn(
                  "inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3 text-sm outline-none transition-colors duration-(--duration-quick) hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none sm:px-4",
                  active
                    ? "border-transparent bg-brand-secondary font-medium text-brand-secondary-foreground"
                    : "border-border text-muted-foreground hover:border-foreground/30",
                )}
              >
                <span className="sm:hidden">
                  {t("shortOption", { days: option })}
                </span>
                <span className="hidden sm:inline">
                  {t("option", { days: option })}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
