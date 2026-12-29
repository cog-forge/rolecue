"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Suspense } from "react";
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
  // Reading the query needs a boundary, or the static pages that show these tabs fail to build.
  return (
    <Suspense fallback={<Tabs section={section} posting={null} />}>
      <FilteredTabs section={section} />
    </Suspense>
  );
}

function FilteredTabs({ section }: { section: WorkspaceSection }) {
  const searchParams = useSearchParams();
  const posting =
    section === "candidates"
      ? (searchParams.get("posting") ?? searchParams.get("postingId"))
      : null;
  return <Tabs section={section} posting={posting} />;
}

function Tabs({
  section,
  posting,
}: {
  section: WorkspaceSection;
  posting: string | null;
}) {
  const t = useTranslations("common.shell.sections");
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label={t(`${section}.label`)}>
      <ul className="flex flex-wrap gap-1 border-b border-border">
        {workspaceSections[section].map((tab) => {
          const active = isSectionTabActive(tab, pathname);
          const href = posting
            ? `${tab.href}?posting=${encodeURIComponent(posting)}`
            : tab.href;
          return (
            <li key={tab.key}>
              <Link
                href={href}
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
