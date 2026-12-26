"use client";

import { Fragment } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Slash } from "lucide-react";
import {
  getActiveNavigation,
  getActiveSectionTab,
  getBreadcrumbSteps,
} from "@/config/navigation";
import type { ProductRole } from "@/config/permissions";
import { MotionPresenceSwap } from "@/components/motion";
import { cn } from "@/lib/utils";
import { useNavigationLabels } from "./navigation-labels";
import { useBreadcrumbLabels } from "./breadcrumb-labels";

type Crumb = { label: string; href?: string };

// Where you are, one step per level separated by "/": the sidebar page, its section tab, then each
// deeper level of the URL (a record, its sub-page). Every step but the current page links back up.
// On a phone only the current page shows, in full: two crumbs in the space left beside the coins
// and the language switcher both truncate to a few letters, and every page has its own back link.
export function WorkspaceBreadcrumb({
  role,
  pathname,
}: {
  role: ProductRole;
  pathname: string;
}) {
  const t = useTranslations("common.shell");
  const labels = useNavigationLabels();
  const records = useBreadcrumbLabels();
  const activeItem = getActiveNavigation(role, pathname);
  const activeSection = activeItem ? getActiveSectionTab(pathname) : undefined;
  const crumbs: Crumb[] = [
    {
      label: activeItem
        ? labels.item(activeItem.label)
        : pathname === "/profile"
          ? t("pageProfile")
          : pathname === "/settings"
            ? t("pageSecurity")
            : t("pageDefault"),
      href: activeItem?.href,
    },
  ];
  if (activeSection)
    crumbs.push({
      label: t(`sections.${activeSection.tab.key}`),
      href: activeSection.tab.href,
    });
  for (const step of getBreadcrumbSteps(
    role,
    pathname,
    activeItem,
    activeSection,
  ))
    crumbs.push({
      label:
        "key" in step
          ? t(`crumbs.${step.key}`)
          : (records[step.record] ?? t("crumbs.details")),
      href: step.href,
    });
  const last = crumbs.length - 1;

  return (
    <nav aria-label={t("breadcrumb")} className="min-w-0">
      <MotionPresenceSwap swapKey={pathname} y={3}>
        <ol className="flex min-w-0 items-center gap-1.5 text-sm">
          {crumbs.map((crumb, index) => (
            <Fragment key={index}>
              {index > 0 && (
                <li
                  aria-hidden
                  className={cn(
                    "shrink-0 text-muted-foreground/60 max-sm:hidden",
                  )}
                >
                  <Slash className="size-3.5" />
                </li>
              )}
              <li
                className={cn(
                  "min-w-0",
                  index < last && "shrink-[2] max-sm:hidden",
                )}
              >
                {index === last ? (
                  <span
                    aria-current="page"
                    title={crumb.label}
                    className="block truncate font-semibold"
                  >
                    {crumb.label}
                  </span>
                ) : crumb.href ? (
                  <Link
                    href={crumb.href}
                    title={crumb.label}
                    className="block truncate rounded-sm text-muted-foreground transition-colors duration-(--duration-quick) hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    title={crumb.label}
                    className="block truncate text-muted-foreground"
                  >
                    {crumb.label}
                  </span>
                )}
              </li>
            </Fragment>
          ))}
        </ol>
      </MotionPresenceSwap>
    </nav>
  );
}
