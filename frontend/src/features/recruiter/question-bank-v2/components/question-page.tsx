"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { qbankKeys } from "../api/qbank2";
import type { SearchResult } from "../api/types";
import { QuestionDetail } from "./question-detail";

// Full work-item page. `e` jumps to editing, `[` / `]` move through the result set the user came from.
export function QuestionPage({ questionRef }: { questionRef: string }) {
  const t = useTranslations("qbank.detail");
  const router = useRouter();
  const cache = useQueryClient();
  const user = useSessionUser();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "") ||
        el?.isContentEditable ||
        e.metaKey ||
        e.ctrlKey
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
      const lists = cache.getQueriesData<InfiniteData<SearchResult>>({
        queryKey: [...qbankKeys.all(user.id), "search"],
      });
      for (const [, data] of lists) {
        const keys =
          data?.pages.flatMap((p) => p.items.map((i) => i.key)) ?? [];
        const at = keys.findIndex(
          (k) => k.toLowerCase() === questionRef.toLowerCase(),
        );
        if (at === -1) continue;
        const next = keys[at + (e.key === "]" ? 1 : -1)];
        if (next) router.push(`/recruiter/question-bank/${next}`);
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cache, questionRef, router, user.id]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHeader
        back={{ href: "/recruiter/question-bank", label: t("back") }}
        title={
          questionRef.toUpperCase().startsWith("QB-")
            ? questionRef.toUpperCase()
            : t("title")
        }
      />
      <QuestionDetail questionRef={questionRef} mode="page" />
      <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        {t("shortcuts")}
      </p>
    </div>
  );
}
