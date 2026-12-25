"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Building2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { renderAvatarPortrait } from "@/components/avatar-viewer/render-portrait";
import {
  companyInterviewerKey,
  getCompanyInterviewer,
} from "../api/company-interviewer";

// This portrait has its own short-lived grant; it never calls the Recruiter's inventory API.
export function CompanyInterviewer({
  userId,
  applicationId,
}: {
  userId: string;
  applicationId: string;
}) {
  const t = useTranslations("candidate.applications.interviewer");
  const detail = useQuery({
    queryKey: companyInterviewerKey(userId, applicationId),
    queryFn: ({ signal }) => getCompanyInterviewer(applicationId, signal),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
    refetchInterval: 60_000,
    retry: false,
  });
  const [portrait, setPortrait] = useState<{
    url: string;
    accessUrl: string;
  } | null>(null);
  const grant = detail.data?.model_access;
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    if (grant && !detail.isError) {
      void renderAvatarPortrait(
        {
          url: grant.url,
          method: grant.method,
          headers: grant.headers,
          expiresAt: grant.expires_at,
        },
        controller.signal,
      )
        .then((result) => {
          if (controller.signal.aborted) {
            URL.revokeObjectURL(result);
            return;
          }
          url = result;
          setPortrait({ url: result, accessUrl: grant.url });
        })
        .catch(() => {
          if (!controller.signal.aborted) setPortrait(null);
        });
    }
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [grant, detail.isError]);
  const visiblePortrait =
    portrait?.accessUrl === grant?.url ? portrait?.url : null;
  return (
    <section
      className="flex items-center gap-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4"
      aria-label={t("title")}
      aria-busy={detail.isPending}
    >
      <div className="relative grid h-28 w-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
        {detail.isPending ? (
          <Skeleton className="h-full w-full rounded-lg" />
        ) : visiblePortrait && !detail.isError ? (
          <Image
            src={visiblePortrait}
            alt=""
            fill
            onError={() => setPortrait(null)}
            unoptimized
            className="object-cover"
          />
        ) : (
          <Building2 className="size-8 text-muted-foreground" aria-hidden />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1 text-sm">
        <h2 className="text-xl leading-tight font-bold">{t("title")}</h2>
        {detail.isPending ? (
          <div className="space-y-2 pt-1">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3.5 w-48" />
          </div>
        ) : (
          <>
            {detail.data && !detail.isError && (
              <>
                <p className="font-medium [overflow-wrap:anywhere]">
                  {detail.data.name}
                </p>
                <p className="text-muted-foreground [overflow-wrap:anywhere]">
                  {t("voice", { name: detail.data.voice_name })}
                </p>
              </>
            )}
            <p className="text-xs text-muted-foreground">
              {visiblePortrait && !detail.isError ? t("locked") : t("fallback")}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
