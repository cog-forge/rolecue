"use client";
import { QuotaDialog } from "@/features/quota/quota-dialog";

import { useQuery } from "@tanstack/react-query";
import { Gauge, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { cn } from "@/lib/utils";
import { getPostingQuota, jobPostingKeys } from "../api/job-postings";

// Shows how many active postings the recruiter holds against their limit: neutral with room to spare,
// amber when nearly full, red at the limit (creating another is then refused).
export function usePostingQuota() {
  const user = useSessionUser();
  return useQuery({
    queryKey: jobPostingKeys.quota(user.id),
    queryFn: ({ signal }) => getPostingQuota(signal),
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
    retry: false,
  });
}

export function PostingQuota() {
  const t = useTranslations("recruiter.postings.quota");
  const { data } = usePostingQuota();
  if (!data) return null;
  const full = data.active >= data.limit;
  const nearly = !full && data.limit > 0 && data.active / data.limit >= 0.8;
  const percent = Math.min(
    100,
    Math.round((data.active / Math.max(1, data.limit)) * 100),
  );
  const Icon = full ? TriangleAlert : Gauge;
  return (
    <div
      id="posting-quota-note"
      role={full ? "alert" : "status"}
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-sm",
        full
          ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
          : nearly
            ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
            : "bg-muted/30",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="font-semibold tabular-nums">
        {t("usage", { active: data.active, limit: data.limit })}
      </span>
      <span
        className="h-1.5 w-32 overflow-hidden rounded-full bg-foreground/10"
        aria-hidden
      >
        <span
          className={cn(
            "block h-full rounded-full",
            full ? "bg-rose-500" : nearly ? "bg-amber-500" : "bg-brand-primary",
          )}
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className="text-xs">
        {full ? t("full") : nearly ? t("nearly") : t("hint")}
      </span>
      <QuotaDialog initial="max_active_job_postings" />
    </div>
  );
}
