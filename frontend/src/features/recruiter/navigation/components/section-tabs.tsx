"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import {
  isSectionTabActive,
  workspaceSections,
  type WorkspaceSection,
} from "@/config/navigation";

// A local navigation layer for a destination that groups two related lists (Candidates: CV inbox
// and interview results; Library: questions and scoring guides). It sits under the page title,
// never in the sidebar. Plain links, so every tab is deep-linkable and keyboard reachable; the
// active tab is marked by weight, an indicator and aria-current rather than colour alone.
export function SectionTabs({ section }: { section: WorkspaceSection }) {
  const t = useTranslations("common.shell.sections");
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label={t(`${section}.label`)}>
      <ul className="flex flex-wrap gap-1 border-b border-border">
        {workspaceSections[section].map((tab) => {
          const active = isSectionTabActive(tab, pathname);
          return (
            <li key={tab.key}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  active
                    ? "border-primary font-semibold text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {t(tab.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
