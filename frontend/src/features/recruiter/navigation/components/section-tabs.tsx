"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { routes } from "@/config/routes";

type Section = "library" | "candidates";

const sections: Record<
  Section,
  readonly { key: string; href: string; match: readonly string[] }[]
> = {
  library: [
    {
      key: "questions",
      href: routes.recruiter.questionBank,
      match: [routes.recruiter.questionBank],
    },
    {
      key: "scoringGuides",
      href: routes.recruiter.rubrics,
      match: [routes.recruiter.rubrics],
    },
    {
      key: "documents",
      href: routes.recruiter.knowledge,
      match: [routes.recruiter.knowledge],
    },
  ],
  candidates: [
    {
      key: "inbox",
      href: routes.recruiter.applications,
      match: [routes.recruiter.applications],
    },
    {
      key: "results",
      href: routes.recruiter.interviewResults,
      match: [routes.recruiter.interviewResults],
    },
  ],
};

// A local navigation layer for a destination that groups two related lists (Candidates: CV inbox
// and interview results; Library: questions and scoring guides). Plain links, so every tab is
// deep-linkable and keyboard reachable; the active tab is marked by weight, an indicator and
// aria-current rather than colour alone.
export function SectionTabs({ section }: { section: Section }) {
  const t = useTranslations("common.shell.sections");
  const pathname = usePathname() ?? "";
  const labels: Record<string, string> = {
    questions: t("library.questions"),
    scoringGuides: t("library.scoringGuides"),
    documents: t("library.documents"),
    inbox: t("candidates.inbox"),
    results: t("candidates.results"),
  };
  const navLabel =
    section === "library" ? t("library.label") : t("candidates.label");
  return (
    <nav aria-label={navLabel} className="mb-4 -mt-2">
      <ul className="flex flex-wrap gap-1 border-b border-border">
        {sections[section].map((tab) => {
          const active = tab.match.some(
            (prefix) =>
              pathname === prefix || pathname.startsWith(`${prefix}/`),
          );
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
                {labels[tab.key]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
