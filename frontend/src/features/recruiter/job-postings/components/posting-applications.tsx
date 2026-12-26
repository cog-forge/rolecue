"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  applicationKeys,
  listPostingApplications,
} from "@/features/recruiter/applications/api/applications";
import {
  defaultApplicationFilters,
  type ApplicationFilters,
} from "@/features/recruiter/applications/utils/application-filters";
import type { JobPosting } from "../schemas/job-posting-schema";
import { postingInboxHref, takesApplications } from "../utils/posting-guidance";
import { cn } from "@/lib/utils";

const awaitingFilters: ApplicationFilters = {
  ...defaultApplicationFilters,
  status: "pending",
};

// A short summary of the posting's applications. Screening happens in the review inbox, so this
// only says how many there are and how many wait, and links there.
export function PostingApplications({ posting }: { posting: JobPosting }) {
  const t = useTranslations("recruiter.postings.applications");
  const user = useSessionUser();
  const enabled = takesApplications(posting.status);
  // Same key as the capacity panel's count, so the two share one request.
  const all = useQuery({
    queryKey: applicationKeys.posting(
      user.id,
      posting.id,
      defaultApplicationFilters,
    ),
    queryFn: ({ signal }) =>
      listPostingApplications(posting.id, defaultApplicationFilters, signal),
    enabled,
    retry: false,
  });
  const awaiting = useQuery({
    queryKey: applicationKeys.posting(user.id, posting.id, awaitingFilters),
    queryFn: ({ signal }) =>
      listPostingApplications(posting.id, awaitingFilters, signal),
    enabled,
    retry: false,
  });

  const total = all.data?.pagination.total;
  const waiting = awaiting.data?.pagination.total;
  return (
    <section
      aria-labelledby="applications-heading"
      className={
        waiting && waiting > 0
          ? "flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-hero p-5 text-hero-foreground"
          : "flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5"
      }
    >
      <div className="min-w-0 space-y-0.5">
        <h2
          id="applications-heading"
          className="text-xl leading-tight font-bold"
        >
          {t("title")}
        </h2>
        {!enabled ? (
          <p className="text-xs text-muted-foreground">{t("notOpen")}</p>
        ) : all.isPending || awaiting.isPending ? (
          <div role="status">
            <Skeleton className="h-5 w-48 rounded-md" />
            <span className="sr-only">{t("loading")}</span>
          </div>
        ) : total === undefined || waiting === undefined ? (
          <p role="alert" className="text-xs text-muted-foreground">
            {t.rich("loadFailed", {
              inbox: (chunks) => (
                <Link
                  href={postingInboxHref(posting.id)}
                  className="font-medium underline underline-offset-4"
                >
                  {chunks}
                </Link>
              ),
            })}
          </p>
        ) : (
          <p
            className={cn(
              "text-sm",
              waiting > 0 ? "text-hero-muted" : "text-muted-foreground",
            )}
          >
            {t.rich("summary", {
              total,
              waiting,
              count: (chunks) => (
                <span className="font-semibold tabular-nums">{chunks}</span>
              ),
            })}
          </p>
        )}
      </div>
      {enabled && total !== undefined && waiting !== undefined && (
        <Button
          asChild
          size="sm"
          variant={waiting > 0 ? "default" : "outline"}
          className="h-9 shrink-0 rounded-full px-4"
        >
          <Link
            href={postingInboxHref(posting.id, waiting > 0 ? "pending" : "all")}
          >
            {waiting > 0 ? t("reviewWaiting", { waiting }) : t("open")}
          </Link>
        </Button>
      )}
    </section>
  );
}
