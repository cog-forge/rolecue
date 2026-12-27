"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FileText, FileType2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { cn } from "@/lib/utils";
import { getOriginalDocument, roleProfileKeys } from "../api/requests";
import { markEvidence } from "../lib/evidence";
import { useRoleError } from "../lib/use-role-error";
import type { RoleProfile } from "../schemas/role-profile-schema";

type Requirements = Parameters<typeof markEvidence>[1];

/**
 * The job description beside its requirements. What was found is marked in the text: the words of a requirement are bold, the
 * sentence that proves it is tinted, and the requirement being looked at stands out.
 */
export function RoleSourcePane({
  profile,
  requirements,
  active,
  onPick,
  className,
}: {
  profile: RoleProfile;
  requirements: Requirements;
  /** The requirement being looked at, by index. */
  active: number | null;
  /** A marked piece of text was chosen. */
  onPick: (index: number) => void;
  className?: string;
}) {
  const t = useTranslations("candidate.roleProfiles.source");
  const [view, setView] = useState("text");
  const pdf = view === "pdf" && profile.hasOriginalDocument;
  return (
    <section
      aria-label={t("label")}
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-3xl bg-card shadow-card ring-1 ring-border/70",
        className,
      )}
    >
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 sm:px-5">
        <h2 className="text-lg leading-tight font-bold">{t("title")}</h2>
        {profile.hasOriginalDocument && (
          <SlidingTabs
            variant="pill"
            value={view}
            onValueChange={setView}
            aria-label={t("view")}
            listClassName="h-auto! items-stretch rounded-full bg-muted p-1"
            triggerClassName="h-auto min-h-9 rounded-full px-3 [&>span[aria-hidden=true]]:rounded-full"
            tabs={[
              {
                value: "text",
                label: (
                  <>
                    <FileText aria-hidden /> {t("text")}
                  </>
                ),
              },
              {
                value: "pdf",
                label: (
                  <>
                    <FileType2 aria-hidden /> {t("pdf")}
                  </>
                ),
              },
            ]}
          />
        )}
      </div>
      {pdf ? (
        <OriginalPdf profile={profile} />
      ) : profile.rawText ? (
        <EvidenceText
          text={profile.rawText}
          requirements={requirements}
          active={active}
          onPick={onPick}
        />
      ) : (
        <p className="p-5 text-sm text-muted-foreground">{t("missing")}</p>
      )}
    </section>
  );
}

const EvidenceText = memo(function EvidenceText({
  text,
  requirements,
  active,
  onPick,
}: {
  text: string;
  requirements: Requirements;
  active: number | null;
  onPick: (index: number) => void;
}) {
  const t = useTranslations("candidate.roleProfiles.source");
  const box = useRef<HTMLDivElement>(null);
  const pieces = useMemo(
    () => markEvidence(text, requirements),
    [text, requirements],
  );
  const target =
    active === null
      ? -1
      : Math.max(
          pieces.findIndex((piece) => piece.evidence.includes(active)),
          // A requirement added by hand has no quote; its name can still be in the text.
          pieces.some((piece) => piece.evidence.includes(active))
            ? -1
            : pieces.findIndex((piece) => piece.names.includes(active)),
        );
  // Only the text scrolls, never the page: the reader's place in the list must not move.
  useEffect(() => {
    const pane = box.current;
    const piece = pane?.querySelector<HTMLElement>(`[data-piece="${target}"]`);
    if (!pane || !piece) return;
    const top = piece.offsetTop - pane.offsetTop;
    if (
      top >= pane.scrollTop &&
      top + piece.offsetHeight <= pane.scrollTop + pane.clientHeight
    )
      return;
    pane.scrollTo({
      top: top - pane.clientHeight / 3,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, [target]);
  return (
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label={t("text")}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 text-sm leading-7 wrap-anywhere whitespace-pre-wrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-5"
    >
      {pieces.map((piece, position) => {
        const found = [...piece.names, ...piece.evidence];
        if (!found.length) return piece.text;
        const lit = active !== null && found.includes(active);
        return (
          // The same jump is on every requirement row, so the marks add no tab stops of their own.
          <mark
            key={position}
            data-piece={position}
            data-active={lit || undefined}
            onClick={() => onPick(found[0])}
            className={cn(
              "cursor-pointer rounded-sm bg-brand-secondary/50 box-decoration-clone py-0.5 text-foreground transition-colors duration-(--duration-quick) hover:bg-brand-secondary motion-reduce:transition-none",
              piece.names.length > 0 && "font-bold text-brand-primary-ink",
              lit && "bg-tone-sun-soft text-foreground hover:bg-tone-sun-soft",
            )}
          >
            {piece.text}
          </mark>
        );
      })}
    </div>
  );
});

function OriginalPdf({ profile }: { profile: RoleProfile }) {
  const t = useTranslations("candidate.roleProfiles.source");
  const roleError = useRoleError();
  const user = useSessionUser();
  const file = useQuery({
    queryKey: [...roleProfileKeys.detail(user.id, profile.id), "document"],
    queryFn: () => getOriginalDocument(profile.id),
    // The link is signed for a few minutes; a reader who comes back later gets a new one.
    staleTime: 60_000,
    gcTime: 60_000,
    retry: false,
  });
  if (file.isPending)
    return (
      <div role="status" aria-label={t("loadingPdf")} className="flex-1 p-4">
        <Skeleton className="h-full min-h-96 rounded-xl" />
      </div>
    );
  if (file.isError)
    return (
      <ErrorState
        variant="inline"
        description={roleError(file.error)}
        onRetry={() => void file.refetch()}
        isRetrying={file.isFetching}
      />
    );
  return (
    <>
      <iframe
        src={file.data}
        title={t("pdfTitle", { title: profile.title })}
        referrerPolicy="no-referrer"
        className="min-h-96 w-full flex-1 bg-muted"
      />
      <a
        href={file.data}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-11 items-center justify-center gap-1.5 border-t text-sm font-medium text-brand-primary-ink underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        {t("openPdf")}
        <ExternalLink className="size-3.5" aria-hidden />
      </a>
    </>
  );
}
