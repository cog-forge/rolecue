"use client";

import { SearchSelect } from "@/components/ui/search-select";
import { usePlaceName, usePlaceOptions } from "@/features/locations/places";
import { EmptyState } from "@/components/ui/empty-state";

import { ErrorState } from "@/components/ui/error-state";

import {
  useEffect,
  useSyncExternalStore,
  type ComponentProps,
  type FormEvent,
  type MouseEvent,
} from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import {
  keepPreviousData,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Bookmark, BriefcaseBusiness, Eye, MapPin } from "lucide-react";
import {
  ClearFilter,
  FilterBar,
  FilterSelect,
  useTypedFilter,
} from "@/components/data-table/filter-bar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { MotionPresenceSwap } from "@/components/motion";
import { FilterChips } from "@/components/data-table/panel-controls";
import { Badge } from "@/components/ui/badge";
import {
  getJobBoard,
  getJobBoardPosting,
  jobBoardKeys,
} from "../api/job-board";
import type { BoardPosting } from "../schemas/job-board-schema";
import { apiStatus, isAccessDenied } from "../utils/api-error";
import {
  BOARD_EMPLOYMENT_TYPES,
  BOARD_LEVELS,
  BOARD_PAGE_SIZE,
  BOARD_POSTED_WINDOWS,
  BOARD_SORTS,
  FILTER_MAX,
  boardSearch,
  defaultBoardFilters,
  hasTextFilters,
  isFilterTooLong,
  parseBoardFilters,
  parseSelectedJob,
  savedJobsHref,
  type BoardFilters,
  type BoardLevel,
  type BoardPostedWindow,
  type BoardSort,
} from "../utils/board-filters";
import {
  fullDate,
  isFresh,
  levelText,
  publicationText,
  salaryText,
} from "../utils/format";
import { useJobMemory } from "../lib/job-memory";
import { CompanyMark } from "./company-mark";
import { JobPostingDetail } from "./job-posting-detail";
import { SalaryFilter } from "./salary-filter";
import { SaveJobButton } from "./save-job-button";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useEmploymentType } from "@/lib/i18n/employment-type";

// The list and the selected posting sit side by side from Tailwind's lg breakpoint.
const DESKTOP = "(min-width: 1024px)";
// How many skills a card previews before "+N".
const SKILLS_ON_CARD = 3;

function subscribeDesktop(onChange: () => void) {
  const media = window.matchMedia(DESKTOP);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
// False on the server and in the first client render, so the markup matches before hydration.
function useDesktop() {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP).matches,
    () => false,
  );
}

const boardHref = (filters: BoardFilters) =>
  `${routes.jobs}${boardSearch(filters)}`;

// The detail page gets the board filters in "back" so its back link returns to the same results.
function postingHref(id: string, filters: BoardFilters) {
  const back = boardSearch(filters).slice(1);
  return `${routes.job(id)}${back ? `?${new URLSearchParams({ back })}` : ""}`;
}

// Filter changes update the URL with the History API instead of a route navigation, so the page
// is not re-rendered by the server and the current results stay visible while the next ones load.
function pushFilters(filters: BoardFilters) {
  window.history.pushState(null, "", boardHref(filters));
}
// Typing rewrites the current entry, so Back does not walk through half-typed words.
function replaceFilters(filters: BoardFilters) {
  window.history.replaceState(null, "", boardHref(filters));
}

// A real link (open in new tab and copy link still work) whose plain click stays on the page.
function FilterLink({
  filters,
  onClick,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & { filters: BoardFilters }) {
  return (
    <Link
      {...props}
      href={boardHref(filters)}
      scroll={false}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        pushFilters(filters);
      }}
    />
  );
}

function useBoardParams() {
  const params = useSearchParams();
  const record: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    record[key] = values.length === 1 ? values[0] : values;
  }
  return {
    filters: parseBoardFilters(record),
    job: parseSelectedJob(record),
    savedView: params.get("view") === "saved",
  };
}

export function JobBoard() {
  const t = useTranslations("candidate.jobBoard.board");
  const fmt = useFormatters();
  const user = useSessionUser();
  const cache = useQueryClient();
  const { filters, job, savedView } = useBoardParams();
  const desktop = useDesktop();
  const { memory, toggleSaved } = useJobMemory(user.id);
  const query = useQuery({
    queryKey: jobBoardKeys.list(user.id, filters),
    queryFn: ({ signal }) => getJobBoard(filters, signal),
    enabled: !savedView,
    refetchOnMount: "always",
    retry: false,
    // Keep showing the previous results while another search or page loads.
    placeholderData: keepPreviousData,
  });
  const switching = query.isPlaceholderData;
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    // A role or lock change shows up as 401/403; let the session gate re-check access.
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  const page = query.data;
  // While the next results load, the counts describe the results still on screen, not the URL.
  const offset = page?.pagination.offset ?? 0;
  const total = page?.pagination.total ?? 0;
  const shownPage = Math.floor(offset / BOARD_PAGE_SIZE) + 1;
  const firstRow = total === 0 ? 0 : offset + 1;
  const lastRow = Math.min(offset + (page?.items.length ?? 0), total);
  const counts = {
    first: fmt.number(firstRow),
    last: fmt.number(lastRow),
    total: fmt.number(total),
  };
  const filtered = hasTextFilters(filters);
  // An empty previous result says nothing about the new search, so show loading instead.
  const loading = query.isPending || (switching && page?.items.length === 0);
  // On wide screens a posting is always open beside the list: the one in the URL, else the first.
  const selected = desktop ? (job ?? page?.items[0]?.id ?? null) : null;

  return (
    <section className="w-full space-y-6">
      <PageHeader title={t("title")} />

      <div className="space-y-3">
        <FilterChips<"all" | "saved">
          label={t("view")}
          value={savedView ? "saved" : "all"}
          options={[
            { id: "all", label: t("allJobs") },
            {
              id: "saved",
              label: memory.saved.length
                ? t("savedCount", { count: memory.saved.length })
                : t("saved"),
            },
          ]}
          onChange={(view) =>
            window.history.pushState(
              null,
              "",
              view === "saved" ? savedJobsHref() : boardHref(filters),
            )
          }
        />
        {!savedView && (
          <FilterForm
            filters={filters}
            total={loading || !page ? null : total}
          />
        )}
      </div>

      {savedView ? (
        <SavedJobs
          ids={memory.saved}
          viewed={memory.viewed}
          job={job}
          desktop={desktop}
          onToggle={toggleSaved}
        />
      ) : loading ? (
        <div
          role="status"
          className="lg:grid lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:items-start lg:gap-6"
        >
          <div className="space-y-3">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
          <div className="hidden space-y-4 rounded-2xl p-6 lg:block bg-card shadow-card ring-1 ring-border/70">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-11 w-44 rounded-2xl" />
            <div className="grid grid-cols-4 gap-3">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-16 rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-48 rounded-xl" />
          </div>
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : denied ? (
        <ErrorState
          title={t("deniedTitle")}
          description={t("accessChecking")}
        ></ErrorState>
      ) : query.isError ? (
        <ErrorState
          title={t("errorTitle")}
          description={t("errorText")}
          onRetry={() => void query.refetch()}
          retryLabel={t("retry")}
          isRetrying={query.isFetching}
        ></ErrorState>
      ) : page && page.items.length === 0 && total > 0 ? (
        <EmptyState cue="think" title={t("pastEnd")} description="">
          <Button
            asChild
            variant="outline"
            className="h-auto min-h-11 py-2 whitespace-normal"
          >
            <FilterLink filters={{ ...filters, page: 1 }}>
              {t("firstPage")}
            </FilterLink>
          </Button>
        </EmptyState>
      ) : page && page.items.length === 0 ? (
        <EmptyState
          icons={[BriefcaseBusiness]}
          cue={filtered ? "think" : "hello"}
          title={filtered ? t("noMatchTitle") : t("emptyTitle")}
          description={filtered ? t("noMatchText") : t("emptyText")}
        >
          {filtered ? (
            <Button
              asChild
              variant="outline"
              className="h-auto min-h-11 py-2 whitespace-normal"
            >
              <FilterLink filters={defaultBoardFilters}>
                {t("clearSearch")}
              </FilterLink>
            </Button>
          ) : (
            <Button
              asChild
              variant="outline"
              className="h-auto min-h-11 py-2 whitespace-normal"
            >
              <Link href={routes.interviews.root}>{t("practiceAction")}</Link>
            </Button>
          )}
        </EmptyState>
      ) : page ? (
        <>
          <p role="status" className="sr-only">
            {switching ? t("switching") : ""}
          </p>
          <div className="lg:grid lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:items-start lg:gap-6">
            <div className="space-y-4">
              <ul
                aria-label={t("list", counts)}
                aria-busy={switching}
                className={cn(
                  "divide-y rounded-2xl transition-opacity duration-(--duration-fast) motion-reduce:transition-none bg-card shadow-card ring-1 ring-border/70",
                  switching && "opacity-60",
                )}
              >
                {page.items.map((posting) => (
                  <PostingCard
                    key={posting.id}
                    posting={posting}
                    href={postingHref(posting.id, filters)}
                    boardHref={`${routes.jobs}${boardSearch(filters, posting.id)}`}
                    selected={posting.id === selected}
                    viewed={memory.viewed.includes(posting.id)}
                    saved={memory.saved.includes(posting.id)}
                    onToggleSaved={() => toggleSaved(posting.id)}
                  />
                ))}
              </ul>
              <nav
                aria-label={t("pagination")}
                className="flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <p className="text-muted-foreground tabular-nums">
                  {t("showing", counts)}
                </p>
                <div className="flex gap-2">
                  <PageLink
                    label={t("previous")}
                    filters={{ ...filters, page: shownPage - 1 }}
                    disabled={switching || shownPage <= 1}
                  />
                  <PageLink
                    label={t("next")}
                    filters={{ ...filters, page: shownPage + 1 }}
                    disabled={switching || lastRow >= total}
                  />
                </div>
              </nav>
            </div>
            {selected && <PostingPanel id={selected} />}
          </div>
        </>
      ) : null}
    </section>
  );
}

function PostingPanel({ id }: { id: string }) {
  const t = useTranslations("candidate.jobBoard.board");
  return (
    <aside
      key={id}
      aria-label={t("selected")}
      className="hidden rounded-3xl bg-card px-6 pb-6 shadow-card ring-1 ring-border/70 lg:sticky lg:top-header-6 lg:block lg:max-h-[calc(100dvh-var(--workspace-header-height,0px)-3rem)] lg:overflow-y-auto"
    >
      <MotionPresenceSwap swapKey={id} y={6}>
        <JobPostingDetail id={id} variant="panel" />
      </MotionPresenceSwap>
    </aside>
  );
}

function PostingCard({
  posting,
  href,
  boardHref: selectHref,
  selected,
  viewed,
  saved,
  onToggleSaved,
}: {
  posting: BoardPosting;
  /** The posting's own page, for a phone and for a new tab. */
  href: string;
  /** The board with this posting open beside the list. */
  boardHref: string;
  selected: boolean;
  viewed: boolean;
  saved: boolean;
  onToggleSaved: () => void;
}) {
  const t = useTranslations("candidate.jobBoard");
  const fmt = useFormatters();
  const salary = salaryText(posting, fmt, t);
  const employmentType = useEmploymentType();
  const placeName = usePlaceName();
  const skills = posting.top_skills?.slice(0, SKILLS_ON_CARD) ?? [];
  const more = (posting.required_skill_count ?? skills.length) - skills.length;
  const facts = [
    levelText(posting.seniority_level, t),
    posting.employment_type && employmentType(posting.employment_type),
    posting.location && placeName(posting.location),
  ].filter(Boolean);
  return (
    <li
      aria-current={selected || undefined}
      className={cn(
        "group relative flex cursor-pointer gap-3.5 p-4 transition-colors duration-(--duration-quick) first:rounded-t-2xl last:rounded-b-2xl hover:bg-muted has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 motion-reduce:transition-none",
        selected && "bg-accent hover:bg-accent",
      )}
    >
      <CompanyMark name={posting.company_name ?? posting.title} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-snug font-bold [overflow-wrap:anywhere]">
              {/* The stretched link makes the whole card clickable with one tab stop. On wide screens a
                  plain click opens the posting beside the list; below that it opens the posting page. */}
              <Link
                href={href}
                scroll={false}
                onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey ||
                    !window.matchMedia(DESKTOP).matches
                  )
                    return;
                  event.preventDefault();
                  window.history.pushState(null, "", selectHref);
                }}
                className="cursor-pointer rounded-sm underline-offset-4 outline-none group-hover:underline after:absolute after:inset-0 after:rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {posting.title}
              </Link>
            </h2>
            {posting.company_name && (
              <p className="text-sm font-medium [overflow-wrap:anywhere]">
                {posting.company_name}
              </p>
            )}
          </div>
          <SaveJobButton
            title={posting.title}
            saved={saved}
            onToggle={onToggleSaved}
            className="relative z-10 -mt-2 -mr-2"
          />
        </div>
        {salary && (
          <p className="text-sm font-bold text-(--rolecue-status-on-ink) tabular-nums">
            {salary}
          </p>
        )}
        <ul
          aria-label={t("board.details")}
          className="flex flex-wrap text-sm text-muted-foreground"
        >
          {facts.map((fact, i) => (
            <li
              key={i}
              className="[overflow-wrap:anywhere] not-first:before:mx-1.5 not-first:before:content-['·']"
            >
              {fact}
            </li>
          ))}
        </ul>
        {skills.length > 0 && (
          <ul
            aria-label={t("detail.skillsHeading")}
            className="flex flex-wrap gap-1.5 pt-0.5"
          >
            {skills.map((skill) => (
              <li
                key={skill}
                className="max-w-full truncate rounded-full bg-brand-secondary px-2.5 py-0.5 text-xs font-medium text-brand-secondary-foreground"
              >
                {skill}
              </li>
            ))}
            {more > 0 && (
              <li className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                {t("board.moreSkills", { count: more })}
              </li>
            )}
          </ul>
        )}
        <p className="flex items-center gap-2 pt-0.5 text-xs text-muted-foreground tabular-nums">
          <time
            dateTime={posting.published_at ?? posting.created_at}
            title={fullDate(posting.published_at ?? posting.created_at, fmt)}
          >
            {publicationText(posting, fmt, t)}
          </time>
          {viewed ? (
            <span className="inline-flex items-center gap-1">
              <Eye aria-hidden className="size-3.5" />
              {t("board.viewed")}
            </span>
          ) : (
            isFresh(posting) && (
              <Badge className="bg-tone-mint-soft text-tone-mint">
                {t("board.fresh")}
              </Badge>
            )
          )}
        </p>
      </div>
    </li>
  );
}

// The saved jobs are read one by one, because the board has no list of ids. A job that has closed since stays in the list and
// says so, so it does not vanish without a word.
function SavedJobs({
  ids,
  viewed,
  job,
  desktop,
  onToggle,
}: {
  ids: readonly string[];
  viewed: readonly string[];
  job: string | null;
  desktop: boolean;
  onToggle: (id: string) => void;
}) {
  const t = useTranslations("candidate.jobBoard.board");
  const user = useSessionUser();
  const jobs = useQueries({
    queries: ids.map((id) => ({
      queryKey: jobBoardKeys.detail(user.id, id),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getJobBoardPosting(id, signal),
      retry: false,
    })),
  });
  if (!ids.length)
    return (
      <EmptyState
        icons={[Bookmark]}
        cue="hello"
        title={t("savedEmptyTitle")}
        description={t("savedEmptyText")}
      >
        <Button asChild variant="outline" className="h-11">
          <FilterLink filters={defaultBoardFilters}>{t("browse")}</FilterLink>
        </Button>
      </EmptyState>
    );
  const firstOpen = ids.find((_, index) => jobs[index].data);
  const selected = desktop
    ? job && ids.includes(job)
      ? job
      : (firstOpen ?? null)
    : null;
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:items-start lg:gap-6">
      <div className="space-y-3">
        <ul
          aria-label={t("saved")}
          className="divide-y rounded-2xl bg-card shadow-card ring-1 ring-border/70"
        >
          {ids.map((id, index) => {
            const { data, isPending, isFetching, refetch, error } = jobs[index];
            if (data)
              return (
                <PostingCard
                  key={id}
                  posting={{
                    ...data,
                    top_skills: data.requirements
                      .filter((item) => item.type === "required")
                      .map((item) => item.name),
                    required_skill_count: data.requirements.filter(
                      (item) => item.type === "required",
                    ).length,
                  }}
                  href={routes.job(id)}
                  boardHref={savedJobsHref(id)}
                  selected={id === selected}
                  viewed={viewed.includes(id)}
                  saved
                  onToggleSaved={() => onToggle(id)}
                />
              );
            if (isPending)
              return (
                <li key={id} role="status" aria-label={t("loading")}>
                  <Skeleton className="m-4 h-24 rounded-xl" />
                </li>
              );
            const closed = apiStatus(error) === 404;
            return (
              <li
                key={id}
                className="flex items-center justify-between gap-3 p-4 text-sm text-muted-foreground"
              >
                {t(closed ? "savedClosed" : "errorTitle")}
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 shrink-0"
                  disabled={isFetching}
                  onClick={() => (closed ? onToggle(id) : void refetch())}
                >
                  {t(closed ? "savedRemove" : "retry")}
                </Button>
              </li>
            );
          })}
        </ul>
        <p className="px-1 text-xs text-muted-foreground">{t("savedWhere")}</p>
      </div>
      {selected && <PostingPanel id={selected} />}
    </div>
  );
}

function PageLink({
  label,
  filters,
  disabled,
}: {
  label: string;
  filters: BoardFilters;
  disabled: boolean;
}) {
  // The link stays in place when disabled, so keyboard focus is not lost on the first or last page.
  return (
    <Button
      asChild
      variant="outline"
      className="h-auto min-h-11 py-2 whitespace-normal aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
    >
      <FilterLink
        filters={filters}
        aria-disabled={disabled || undefined}
        onClick={(event) => {
          if (disabled) event.preventDefault();
        }}
      >
        {label}
      </FilterLink>
    </Button>
  );
}

const ALL_FILTER = "__all__";
function FilterForm({
  filters,
  total,
}: {
  filters: BoardFilters;
  /** How many postings match, or null while that is unknown. */
  total: number | null;
}) {
  const employmentType = useEmploymentType();
  const t = useTranslations("candidate.jobBoard.filters");
  const tPlaces = useTranslations("common.places");
  const places = usePlaceOptions();
  const locations = [
    { value: ALL_FILTER, label: t("location.placeholder") },
    ...places,
    // A saved link can name a place the list does not have.
    ...(filters.location &&
    !places.some((place) => place.value === filters.location)
      ? [{ value: filters.location, label: filters.location }]
      : []),
  ];
  const place = locations.find((option) => option.value === filters.location);
  const [search, setSearch] = useTypedFilter(
    filters.search,
    (value) => replaceFilters({ ...filters, search: value, page: 1 }),
    (value) => !isFilterTooLong(value),
  );
  const searchTooLong = isFilterTooLong(search);
  const currency = filters.salaryCurrency;

  const updateImmediate = (patch: Partial<BoardFilters>) => {
    // A draft over the API limit would be rejected with a 400; keep the last applied value for it.
    pushFilters({
      ...filters,
      search: searchTooLong ? filters.search : search.trim(),
      ...patch,
      page: 1,
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (searchTooLong) return;
    updateImmediate({});
  };

  return (
    <form noValidate onSubmit={submit}>
      <FilterBar
        label={t("form")}
        search={{
          id: "board-search",
          value: search,
          onChange: setSearch,
          label: t("search.label"),
          placeholder: t("search.placeholder"),
          error: searchTooLong ? t("tooLong", { max: FILTER_MAX }) : undefined,
        }}
        field={
          <div className="relative">
            <label htmlFor="board-location" className="sr-only">
              {t("location.label")}
            </label>
            <MapPin
              className={cn(
                "pointer-events-none absolute top-1/2 left-4 z-10 size-4 -translate-y-1/2",
                place ? "text-brand-primary-ink" : "text-muted-foreground",
              )}
              aria-hidden
            />
            <SearchSelect
              id="board-location"
              value={filters.location || ALL_FILTER}
              onChange={(value) =>
                updateImmediate({ location: value === ALL_FILTER ? "" : value })
              }
              options={locations}
              placeholder={t("location.placeholder")}
              searchPlaceholder={tPlaces("search")}
              emptyText={tPlaces("noMatch")}
              className={cn(
                "h-11 rounded-full bg-card pl-10 text-sm font-medium",
                place &&
                  "border-brand-primary/40 bg-brand-secondary/60 pr-12 text-brand-secondary-foreground hover:bg-brand-secondary [&>svg:last-child]:hidden",
              )}
            />
            {place && (
              <ClearFilter
                name={place.label}
                onClear={() => updateImmediate({ location: "" })}
              />
            )}
          </div>
        }
        count={total === null ? null : t("count", { count: total })}
        onClear={
          hasTextFilters(filters)
            ? () => pushFilters(defaultBoardFilters)
            : undefined
        }
        sort={{
          label: t("sort.label"),
          value: filters.sort ?? "newest",
          // Amounts are only put in order within one currency.
          options: BOARD_SORTS.map((value) =>
            value === "salary_desc" && !currency
              ? { value, label: t("sort.needsCurrency"), disabled: true }
              : { value, label: t(`sort.${value}`) },
          ),
          onChange: (value) => updateImmediate({ sort: value as BoardSort }),
        }}
      >
        <FilterSelect
          label={t("level.label")}
          value={filters.level || ALL_FILTER}
          rest={ALL_FILTER}
          options={[
            { value: ALL_FILTER, label: t("level.all") },
            ...BOARD_LEVELS.map((level) => ({
              value: level as string,
              label: t(`level.${level}`),
            })),
          ]}
          onChange={(value) =>
            updateImmediate({
              level: value === ALL_FILTER ? "" : (value as BoardLevel),
            })
          }
        />
        <FilterSelect
          label={t("type.label")}
          value={filters.type || ALL_FILTER}
          rest={ALL_FILTER}
          options={[
            { value: ALL_FILTER, label: t("type.all") },
            ...BOARD_EMPLOYMENT_TYPES.map((type) => ({
              value: type as string,
              label: employmentType(type),
            })),
          ]}
          onChange={(value) =>
            updateImmediate({ type: value === ALL_FILTER ? "" : value })
          }
        />
        <SalaryFilter filters={filters} onChange={updateImmediate} />
        <FilterSelect
          label={t("posted.label")}
          value={filters.posted || ALL_FILTER}
          rest={ALL_FILTER}
          options={[
            { value: ALL_FILTER, label: t("posted.all") },
            ...BOARD_POSTED_WINDOWS.map((posted) => ({
              value: posted as string,
              label: t(`posted.${posted}`),
            })),
          ]}
          onChange={(value) =>
            updateImmediate({
              posted: value === ALL_FILTER ? "" : (value as BoardPostedWindow),
            })
          }
        />
      </FilterBar>
    </form>
  );
}
