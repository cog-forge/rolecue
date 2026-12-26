"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { qbankKeys } from "../api/qbank2";
import type { SearchResult, WorkItem } from "../api/types";
import { QuestionDetail } from "./question-detail";
import { routes } from "@/config/routes";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";

type CachedSearchData = SearchResult | InfiniteData<SearchResult>;

function extractCachedItems(data: CachedSearchData | undefined): WorkItem[] {
  if (!data || typeof data !== "object") return [];
  if ("items" in data && Array.isArray(data.items)) return data.items;
  if ("pages" in data && Array.isArray(data.pages)) {
    return data.pages.flatMap((page) =>
      Array.isArray(page?.items) ? page.items : [],
    );
  }
  return [];
}

// Full work-item page. `e` jumps to editing, `[` / `]` move through the result set the user came from.
export function QuestionPage({ questionRef }: { questionRef: string }) {
  const t = useTranslations("qbank.detail");
  const router = useRouter();
  const cache = useQueryClient();
  const user = useSessionUser();
  // The key in the URL is already readable (Q-0042), so it names the crumb itself.
  useBreadcrumbLabel(questionRef, questionRef);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "") ||
        el?.isContentEditable ||
        (el instanceof Element && el.closest('[role="dialog"]')) ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      if (e.key === "e") {
        e.preventDefault();
        document
          .querySelector<HTMLTextAreaElement>("main textarea:not([disabled])")
          ?.focus();
        return;
      }
      if (e.key !== "[" && e.key !== "]") return;
      const lists = cache.getQueriesData<CachedSearchData>({
        queryKey: [...qbankKeys.all(user.id), "search"],
      });
      const needle = questionRef.toLowerCase();
      for (const [, data] of lists) {
        const items = extractCachedItems(data);
        const at = items.findIndex(
          (item) =>
            item.key.toLowerCase() === needle ||
            item.id.toLowerCase() === needle,
        );
        if (at === -1) continue;
        const next = items[at + (e.key === "]" ? 1 : -1)];
        if (next) router.push(`/recruiter/question-bank/${next.key}`);
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cache, questionRef, router, user.id]);

  return (
    <div className="w-full space-y-5">
      <QuestionDetail
        questionRef={questionRef}
        mode="page"
        header={(actions) => (
          <PageHeader
            back={{ href: routes.recruiter.questionBank, label: t("back") }}
            title={
              questionRef.toUpperCase().startsWith("QB-")
                ? questionRef.toUpperCase()
                : t("title")
            }
            actions={actions}
          />
        )}
      />
      <p className="text-xs text-muted-foreground">{t("shortcuts")}</p>
    </div>
  );
}
