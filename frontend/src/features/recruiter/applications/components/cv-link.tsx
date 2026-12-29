"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { applicationKeys } from "../api/applications";
import type { ApplicationDetail } from "../schemas/application-detail-schema";

// The API's CV links expire after five minutes, so the detail is reloaded a minute before that.
const REFRESH_BEFORE_EXPIRY_MS = 60 * 1000;
// Never reload more often than this, even if the expiry is already close or the clocks disagree.
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;
const MIN_REFRESH_DELAY_MS = 30 * 1000;

type CvProps = {
  postingId: string;
  applicationId: string;
  cv: ApplicationDetail["cv"];
};

// The link comes from the detail response, so the refresh before expiry reloads the detail rather
// than a separate link.
function useCvRefresh({ postingId, applicationId, cv }: CvProps) {
  const user = useSessionUser();
  const cache = useQueryClient();
  const expiresAt = cv?.expires_at;

  useEffect(() => {
    if (!expiresAt) return;
    // setTimeout wraps around past 2^31-1 ms, which would refetch in a tight loop.
    const delay = Math.min(
      MAX_TIMER_DELAY_MS,
      Math.max(
        MIN_REFRESH_DELAY_MS,
        Date.parse(expiresAt) - Date.now() - REFRESH_BEFORE_EXPIRY_MS,
      ),
    );
    const timer = window.setTimeout(() => {
      void cache.invalidateQueries({
        queryKey: applicationKeys.detail(user.id, postingId, applicationId),
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [cache, user.id, postingId, applicationId, expiresAt]);
}

export function OpenCv({ url }: { url: string }) {
  const t = useTranslations("recruiter.applications.cv");
  const tCommon = useTranslations("common");
  return (
    <Button
      asChild
      size="sm"
      variant="outline"
      className="h-8 shrink-0 rounded-full px-3 text-xs"
    >
      <a href={url} target="_blank" rel="noopener noreferrer">
        <ExternalLink className="size-3.5" aria-hidden />
        {t("open")}
        <span className="sr-only"> {tCommon("labels.opensInNewTab")}</span>
      </a>
    </Button>
  );
}

// Opens the Application's CV in a new tab.
export function CvLink(props: CvProps) {
  const t = useTranslations("recruiter.applications.cv");
  useCvRefresh(props);
  if (!props.cv)
    return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  return <OpenCv url={props.cv.url} />;
}

// Shows the CV inside the page so screening needs no tab switching. The frame keeps the link it
// first loaded: a loaded PDF stays readable after the link expires, and swapping in the refreshed
// link would reload it and lose the reader's place. The new-tab link always uses the fresh one.
// Render it with key={applicationId} so another Application starts a new frame.
export function CvPreview({
  candidateName,
  heading,
  hideOpen = false,
  ...props
}: CvProps & {
  candidateName: string;
  heading?: string;
  // For a page that already puts the new-tab link beside its own heading.
  hideOpen?: boolean;
}) {
  const t = useTranslations("recruiter.applications.cv");
  useCvRefresh(props);
  const [frameUrl] = useState(props.cv?.url ?? null);
  if (!props.cv)
    return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  return (
    <div className="space-y-2">
      {!hideOpen && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {heading ? (
            <h3 className="text-lg font-bold">{heading}</h3>
          ) : (
            <span />
          )}
          <OpenCv url={props.cv.url} />
        </div>
      )}
      <iframe
        // #navpanes=0 keeps the PDF viewer's page thumbnails closed, as the Admin's JD viewer does.
        src={`${(frameUrl ?? props.cv.url).split("#")[0]}#navpanes=0`}
        title={t("frameTitle", { name: candidateName })}
        referrerPolicy="no-referrer"
        className="h-[72dvh] min-h-[28rem] w-full rounded-xl bg-muted"
      />
      <p className="text-xs text-muted-foreground">{t("frameHelp")}</p>
    </div>
  );
}
