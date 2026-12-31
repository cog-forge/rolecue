"use client";

import { useState } from "react";
import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  ChevronDown,
  FileChartColumn,
  GraduationCap,
  Play,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { IconTile } from "@/components/ui/icon-tile";
import { Skeleton } from "@/components/ui/skeleton";
import { openRow } from "@/components/data-table/data-panel";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { formatScore } from "@/features/report/utils/scoring";
import { seniorityLabel } from "@/features/role-profile/lib/labels";
import type { DateRange } from "@/lib/date-range";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { subjectTone } from "@/lib/tone";
import { historyKeys, listInterviewHistory } from "../api/history";
import {
  HISTORY_PAGE_SIZE,
  type HistoryItem,
  type PracticeRole,
} from "../schemas/history-schema";
import { HistoryResult } from "./history-result";

/** How many sessions an open role shows before "Show all". */
const PREVIEW_COUNT = 3;

/** One card per practised role. The role practised last starts open. */
export function PracticeRoles({
  roles,
  range,
}: {
  roles: PracticeRole[];
  range: DateRange;
}) {
  const t = useTranslations("candidate.history");
  return (
    <Accordion
      type="multiple"
      defaultValue={roles.slice(0, 1).map((role) => role.role_profile_id)}
      aria-label={t("practiceList")}
      role="group"
      className="gap-3"
    >
      {roles.map((role) => (
        <AccordionItem
          key={role.role_profile_id}
          value={role.role_profile_id}
          className="overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70 not-last:border-b-0"
        >
          <RoleHeader role={role} />
          <AccordionContent className="pb-0 [&_a]:no-underline">
            <RoleSessions role={role} range={range} />
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

function RoleHeader({ role }: { role: PracticeRole }) {
  const t = useTranslations("candidate.history");
  const labels = useTranslations("candidate.roleProfiles.labels");
  const fmt = useFormatters();
  const facts = [
    role.seniority_level && seniorityLabel(labels, role.seniority_level),
    t("sessions", { count: role.session_count }),
    t("lastPracticed", {
      date: fmt.date(role.last_started_at, "dayMonthYear"),
    }),
  ].filter(Boolean);
  return (
    <AccordionTrigger
      showIndicator={false}
      className="items-start gap-4 rounded-none p-4 font-sans hover:bg-muted/60 hover:no-underline focus-visible:ring-inset sm:items-center md:px-5"
    >
      <IconTile icon={GraduationCap} tone={subjectTone.role} />
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <span className="min-w-0">
          <span className="block text-base font-semibold [overflow-wrap:anywhere]">
            {role.title}
          </span>
          <span className="mt-0.5 block font-normal text-muted-foreground tabular-nums">
            {facts.join(" · ")}
          </span>
        </span>
        <span className="flex gap-6 sm:text-right">
          {/* With one session the best score is the latest one. */}
          {role.session_count > 1 && (
            <RoleScore label={t("best")} value={role.best_score} />
          )}
          <RoleScore label={t("latest")} value={role.latest_score} />
        </span>
      </span>
      <ChevronDown
        aria-hidden
        className="size-5 shrink-0 text-muted-foreground transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) group-aria-expanded/accordion-trigger:rotate-180 motion-reduce:transition-none"
      />
    </AccordionTrigger>
  );
}

function RoleScore({ label, value }: { label: string; value: number | null }) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  return (
    <span className="min-w-14">
      <span className="block text-xs font-normal text-muted-foreground">
        {label}{" "}
      </span>
      {value === null ? (
        <span className="text-lg leading-tight font-normal text-muted-foreground">
          <span aria-hidden>—</span>
          <span className="sr-only">{t("withoutScore")}</span>
        </span>
      ) : (
        <span className="font-heading text-lg leading-tight font-bold tabular-nums">
          {formatScore(value, fmt.number)}
        </span>
      )}
    </span>
  );
}

function RoleSessions({
  role,
  range,
}: {
  role: PracticeRole;
  range: DateRange;
}) {
  const t = useTranslations("candidate.history");
  const user = useSessionUser();
  const [all, setAll] = useState(false);
  const query = useInfiniteQuery({
    queryKey: historyKeys.roleSessions(user.id, role.role_profile_id, range),
    queryFn: ({ pageParam, signal }) =>
      listInterviewHistory(
        {
          type: "practice",
          roleProfileId: role.role_profile_id,
          range,
          page: pageParam,
        },
        signal,
      ),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.page * HISTORY_PAGE_SIZE < last.total ? last.page + 1 : undefined,
    refetchOnMount: "always",
    retry: false,
  });

  if (query.isPending)
    return (
      <div role="status" aria-label={t("loading")}>
        {Array.from(
          { length: Math.min(role.session_count, PREVIEW_COUNT) },
          (_, index) => (
            <div
              key={index}
              className="flex min-h-16 items-center border-t px-4 md:px-5"
            >
              <Skeleton className="h-5 w-full rounded-md" />
            </div>
          ),
        )}
      </div>
    );
  if (query.isError && !query.data)
    return (
      <div className="border-t p-4">
        <ErrorState
          title={t("error")}
          description={t("tryLater")}
          onRetry={() => void query.refetch()}
          retryLabel={t("retry")}
          isRetrying={query.isFetching}
        />
      </div>
    );

  const items = query.data.pages.flatMap((page) => page.items);
  const total = query.data.pages[0]?.total ?? items.length;
  const shown = all ? items : items.slice(0, PREVIEW_COUNT);
  const more = all ? query.hasNextPage : total > PREVIEW_COUNT;
  return (
    <>
      <ul aria-label={t("sessionsOf", { title: role.title })}>
        {shown.map((item) => (
          <SessionRow key={item.id} item={item} title={role.title} />
        ))}
      </ul>
      {more && (
        <div className="border-t px-2 py-1.5 md:pl-15">
          <Button
            type="button"
            variant="ghost"
            className="h-10 cursor-pointer px-4 text-brand-primary-ink hover:text-brand-primary-ink"
            disabled={query.isFetchingNextPage}
            onClick={() => (all ? void query.fetchNextPage() : setAll(true))}
          >
            {all ? t("showMore") : t("showAll", { count: total })}
          </Button>
        </div>
      )}
    </>
  );
}

function SessionRow({ item, title }: { item: HistoryItem; title: string }) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  const date = fmt.date(item.started_at, "localDateTime");
  const running = item.status === "in_progress";
  return (
    <li
      onClick={openRow}
      className="grid min-h-16 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-t px-4 py-2.5 transition-colors duration-(--duration-quick) hover:bg-muted/60 motion-reduce:transition-none md:grid-cols-[minmax(0,1fr)_14rem_9rem] md:pr-5 md:pl-19"
    >
      <time dateTime={item.started_at} className="tabular-nums">
        {date}
      </time>
      <div className="max-md:row-start-2">
        <HistoryResult item={item} />
      </div>
      <div className="flex justify-end max-md:row-span-2 max-md:row-start-1 max-md:col-start-2">
        <Button
          asChild
          variant={running ? "default" : "outline"}
          className="h-10 px-4"
        >
          <Link
            data-row-link
            href={
              running
                ? routes.interviews.room(item.id)
                : routes.reports.detail(item.id)
            }
            aria-label={t(running ? "continueSession" : "openSession", {
              title,
              date,
            })}
          >
            {running ? <Play aria-hidden /> : <FileChartColumn aria-hidden />}
            {t(running ? "continue" : "openReportShort")}
          </Link>
        </Button>
      </div>
    </li>
  );
}
