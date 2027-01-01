"use client";

import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  FileType2,
  LoaderCircle,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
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
 * Collapsible source document pane below the requirements. When a PDF was uploaded, it opens to the
 * PDF by default (with #navpanes=0) and keeps the Text tab with highlighted requirement evidence.
 */
export function RoleSourcePane({
  profile,
  requirements,
  active,
  open,
  onOpenChange,
  view,
  onViewChange,
  onPick,
  className,
}: {
  profile: RoleProfile;
  requirements: Requirements;
  /** The requirement being looked at, by index. */
  active: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: "text" | "pdf";
  onViewChange: (view: "text" | "pdf") => void;
  /** A marked piece of text was chosen. */
  onPick: (index: number) => void;
  className?: string;
}) {
  const t = useTranslations("candidate.roleProfiles.source");
  const panelId = useId();
  const user = useSessionUser();
  const [openingTab, setOpeningTab] = useState(false);
  const file = useQuery({
    queryKey: [...roleProfileKeys.detail(user.id, profile.id), "document"],
    queryFn: () => getOriginalDocument(profile.id),
    enabled: profile.hasOriginalDocument && open,
    // The link is signed for a few minutes; a reader who comes back later gets a new one.
    staleTime: 60_000,
    gcTime: 60_000,
    retry: false,
  });

  const openInNewTab = async () => {
    const tab = window.open("about:blank", "_blank");
    if (!tab) return;
    setOpeningTab(true);
    try {
      const result = await file.refetch();
      if (result.data && !tab.closed) {
        tab.opener = null;
        tab.location.replace(result.data);
      } else {
        tab.close();
      }
    } catch {
      tab.close();
    } finally {
      setOpeningTab(false);
    }
  };

  const pdf = view === "pdf" && profile.hasOriginalDocument;

  return (
    <section
      aria-label={t(profile.hasOriginalDocument ? "label" : "textLabel")}
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-3xl bg-card shadow-card ring-1 ring-border/70",
        className,
      )}
    >
      <div
        className={cn(
          "flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-5",
          open && "border-b",
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => onOpenChange(!open)}
          className="inline-flex min-h-10 flex-1 cursor-pointer items-center gap-2 rounded-lg text-left text-base font-bold transition-colors duration-(--duration-quick) outline-none hover:text-rolecue-brand focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? (
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
          ) : (
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
          )}
          <FileText
            className="size-4 shrink-0 text-rolecue-brand"
            aria-hidden
          />
          <span>{t(profile.hasOriginalDocument ? "title" : "textLabel")}</span>
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {open && profile.hasOriginalDocument && (
            <SlidingTabs
              variant="pill"
              value={view}
              onValueChange={(next) =>
                onViewChange(next === "pdf" ? "pdf" : "text")
              }
              aria-label={t("view")}
              listClassName="h-auto! items-stretch rounded-full bg-muted p-1"
              triggerClassName="h-auto min-h-8 rounded-full px-3 text-xs [&>span[aria-hidden=true]]:rounded-full"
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
          {profile.hasOriginalDocument &&
            (file.data ? (
              <Button
                asChild
                size="sm"
                variant="outline"
                className="h-8 shrink-0 px-3 text-xs"
              >
                <a href={file.data} target="_blank" rel="noopener noreferrer">
                  {t("openPdf")}
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 shrink-0 px-3 text-xs"
                disabled={openingTab}
                onClick={() => void openInNewTab()}
              >
                {openingTab ? (
                  <LoaderCircle
                    className="size-3.5 motion-safe:animate-spin"
                    aria-hidden
                  />
                ) : (
                  <ExternalLink className="size-3.5" aria-hidden />
                )}
                {t("openPdf")}
              </Button>
            ))}
        </div>
      </div>
      {open && (
        <div id={panelId} className="min-h-0">
          {pdf ? (
            <OriginalPdf
              profile={profile}
              url={file.data}
              isPending={file.isPending}
              isError={file.isError}
              error={file.error}
              isFetching={file.isFetching}
              onRetry={() => void file.refetch()}
            />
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
        </div>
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
      className="max-h-[32rem] overflow-y-auto overscroll-contain px-4 py-4 text-sm leading-7 wrap-anywhere whitespace-pre-wrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-5"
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

// The frame keeps the link it first loaded: a loaded PDF stays readable after the link expires, and
// swapping in a refreshed link would reload it and lose the reader's place.
function OriginalPdfFrame({ url, title }: { url: string; title: string }) {
  const [frameUrl] = useState(url);
  return (
    <div className="p-4 sm:p-5">
      <iframe
        src={`${frameUrl.split("#")[0]}#navpanes=0`}
        title={title}
        referrerPolicy="no-referrer"
        className="h-[72dvh] min-h-[28rem] w-full rounded-xl bg-muted"
      />
    </div>
  );
}

function OriginalPdf({
  profile,
  url,
  isPending,
  isError,
  error,
  isFetching,
  onRetry,
}: {
  profile: RoleProfile;
  url: string | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  isFetching: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations("candidate.roleProfiles.source");
  const roleError = useRoleError();
  if (isPending)
    return (
      <div role="status" aria-label={t("loadingPdf")} className="p-4 sm:p-5">
        <Skeleton className="h-[72dvh] min-h-[28rem] rounded-xl" />
      </div>
    );
  if (isError || !url)
    return (
      <ErrorState
        variant="inline"
        description={roleError(error)}
        onRetry={onRetry}
        isRetrying={isFetching}
      />
    );
  return (
    <OriginalPdfFrame
      key={profile.id}
      url={url}
      title={t("pdfTitle", { title: profile.title })}
    />
  );
}
