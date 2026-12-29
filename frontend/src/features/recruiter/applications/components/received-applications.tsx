"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import { cn } from "@/lib/utils";
import type { Application } from "../schemas/application-schema";
import {
  defaultApplicationFilters,
  inboxHref,
  parseSelectedApplication,
} from "../utils/application-filters";
import {
  ApplicationResults,
  ApplicationToolbar,
  pushUrl,
  useApplicationPage,
  useSplitView,
} from "./application-list";
import { ReviewPanel } from "./review-panel";

// The Recruiter's review inbox: every Application on their postings, with the selected one open
// beside the list. Without a selection the first CV awaiting review opens, and a screening
// decision moves straight to the next one, so repeated screening needs no page changes.
export function ReceivedApplications({
  sectionTabs,
}: {
  sectionTabs?: React.ReactNode;
} = {}) {
  const t = useTranslations("recruiter.applications.received");
  const tApps = useTranslations("recruiter.applications");
  const params = useSearchParams();
  const split = useSplitView();
  const { filters, query, href } = useApplicationPage();
  // A decided Application can drop out of a filtered page; the panel keeps showing it.
  const [pinned, setPinned] = useState<{
    id: string;
    postingId: string;
  } | null>(null);
  const [caughtUp, setCaughtUp] = useState<boolean | "page">(false);

  const items = useMemo(() => query.data?.items ?? [], [query.data?.items]);
  const pagination = query.data?.pagination;
  const hasPreviousPage = (pagination?.offset ?? 0) > 0;
  const hasNextPage = pagination
    ? pagination.offset + items.length < pagination.total
    : false;
  const hasOtherPages = hasPreviousPage || hasNextPage;
  const requested = parseSelectedApplication(params.get("application"));
  // With nothing chosen the panel opens the first candidate of the list, not one lower down.
  let index = requested ? items.findIndex((item) => item.id === requested) : -1;
  if (index === -1 && !requested && items.length > 0) index = 0;
  const current = index >= 0 ? items[index] : null;
  const selectedId = current?.id ?? requested;
  const selectedPosting =
    current?.job_posting_id ??
    (pinned && pinned.id === requested ? pinned.postingId : null) ??
    (requested ? filters.posting : null);

  const select = (application: Application) => {
    setCaughtUp(false);
    pushUrl(inboxHref(filters, application.id));
  };
  const nextPending = () => {
    for (let step = 1; step <= items.length; step++) {
      const candidate = items[(index + step) % items.length];
      if (candidate.status === "pending" && candidate.id !== selectedId)
        return candidate;
    }
    return null;
  };
  const panelOpen = split && !!selectedId && !!selectedPosting;
  const offPage =
    !query.isPending &&
    !!query.data &&
    !!requested &&
    !current &&
    !selectedPosting;
  const isFiltered =
    filters.status !== "all" || filters.search !== "" || filters.page > 1;

  // Choosing an application far down the list brings its panel, which starts at the top, into view.
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = panelRef.current;
    if (panel && panel.getBoundingClientRect().top < 0)
      panel.scrollIntoView({ block: "start" });
  }, [selectedId]);

  // ATS keyboard navigation (J/K or ArrowDown/ArrowUp) to triage candidates rapidly.
  useEffect(() => {
    if (!panelOpen || items.length < 2) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      // An open dialog or menu (reject reason, last-slot confirmation) owns the keyboard: moving the
      // selection underneath it would unmount the panel the dialog belongs to.
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"]',
        )
      )
        return;
      if (
        (e.key === "j" || e.key === "ArrowDown") &&
        index < items.length - 1
      ) {
        e.preventDefault();
        setCaughtUp(false);
        pushUrl(inboxHref(filters, items[index + 1].id));
      } else if ((e.key === "k" || e.key === "ArrowUp") && index > 0) {
        e.preventDefault();
        setCaughtUp(false);
        pushUrl(inboxHref(filters, items[index - 1].id));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panelOpen, items, index, filters]);

  return (
    <section className="w-full space-y-5">
      <PageHeader
        back={
          filters.posting
            ? {
                href: routes.recruiter.jobPosting(filters.posting),
                label: "Back to job posting",
              }
            : undefined
        }
        title={t("title")}
        description={t("description")}
        tabs={sectionTabs}
      />
      <ApplicationToolbar />
      {offPage && requested && (
        <Notice role="status" tone="info" title={tApps("panel.offPageTitle")}>
          <p className="text-muted-foreground">{tApps("panel.offPageBody")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {items.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="bg-card"
                onClick={() => {
                  setCaughtUp(false);
                  pushUrl(href(filters));
                }}
              >
                {tApps("panel.showFirstOnPage")}
              </Button>
            )}
            {hasNextPage && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="bg-card"
                onClick={() => {
                  setCaughtUp(false);
                  pushUrl(
                    inboxHref(
                      { ...filters, page: filters.page + 1 },
                      requested,
                    ),
                  );
                }}
              >
                {tApps("panel.goToNextPage")}
              </Button>
            )}
            {isFiltered && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="bg-card"
                onClick={() => {
                  setCaughtUp(false);
                  pushUrl(inboxHref(defaultApplicationFilters, requested));
                }}
              >
                {tApps("list.showAll")}
              </Button>
            )}
          </div>
        </Notice>
      )}
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] items-start gap-5",
          panelOpen && "lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]",
        )}
      >
        <ApplicationResults
          selectedId={panelOpen ? selectedId : null}
          onSelect={select}
        />
        {panelOpen && selectedId && selectedPosting && (
          // The page is the only scroller: a scrolling box here cut off the cards edges.
          <div
            ref={panelRef}
            className="scroll-mt-[calc(var(--workspace-header-height,0px)+1rem)]"
          >
            <ReviewPanel
              key={selectedId}
              postingId={selectedPosting}
              applicationId={selectedId}
              position={
                index >= 0
                  ? {
                      index: (pagination?.offset ?? 0) + index,
                      count: pagination?.total ?? items.length,
                    }
                  : null
              }
              onPrevious={
                index > 0 ? () => select(items[index - 1]) : undefined
              }
              onNext={
                index >= 0 && index < items.length - 1
                  ? () => select(items[index + 1])
                  : undefined
              }
              caughtUp={caughtUp}
              onNextPage={
                hasNextPage
                  ? () => {
                      setCaughtUp(false);
                      pushUrl(href({ ...filters, page: filters.page + 1 }));
                    }
                  : undefined
              }
              onPreviousPage={
                hasPreviousPage
                  ? () => {
                      setCaughtUp(false);
                      pushUrl(href({ ...filters, page: filters.page - 1 }));
                    }
                  : undefined
              }
              onDecided={() => {
                const next = nextPending();
                if (next) {
                  select(next);
                  return;
                }
                setPinned({ id: selectedId, postingId: selectedPosting });
                setCaughtUp(hasOtherPages ? "page" : true);
                pushUrl(inboxHref(filters, selectedId));
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
