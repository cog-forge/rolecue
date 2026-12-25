"use client";

import { SearchSelect } from "@/components/ui/search-select";
import { usePlaceName, usePlaceOptions } from "@/features/locations/places";
import { EmptyState } from "@/components/ui/empty-state";

import { ErrorState } from "@/components/ui/error-state";

import {
  useEffect,
  useState,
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
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  BriefcaseBusiness,
  Building2,
  ChevronRight,
  MapPin,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { MotionPresenceSwap } from "@/components/motion";
import { getJobBoard, jobBoardKeys } from "../api/job-board";
import type { BoardPosting } from "../schemas/job-board-schema";
import { isAccessDenied } from "../utils/api-error";
import {
  BOARD_EMPLOYMENT_TYPES,
  BOARD_LEVELS,
  BOARD_PAGE_SIZE,
  BOARD_POSTED_WINDOWS,
  BOARD_SALARY_STEPS,
  FILTER_MAX,
  boardSearch,
  defaultBoardFilters,
  hasTextFilters,
  isFilterTooLong,
  parseBoardFilters,
  parseSelectedJob,
  withSalaryCurrency,
  type BoardFilters,
  type BoardLevel,
  type BoardPostedWindow,
  type BoardSort,
} from "../utils/board-filters";
import {
  fullDate,
  levelText,
  publicationText,
  salaryText,
} from "../utils/format";
import { JobPostingDetail } from "./job-posting-detail";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useEmploymentType } from "@/lib/i18n/employment-type";
import { salaryCurrencies, type SalaryCurrency } from "@/lib/salary/currency";
import { salaryAmount } from "@/lib/salary/salary-range";

// The list and the selected posting sit side by side from Tailwind's lg breakpoint.
const DESKTOP = "(min-width: 1024px)";
// How many skills a card previews before "+N".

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
  return { filters: parseBoardFilters(record), job: parseSelectedJob(record) };
}

export function JobBoard() {
  const t = useTranslations("candidate.jobBoard.board");
  const fmt = useFormatters();
  const user = useSessionUser();
  const cache = useQueryClient();
  const { filters, job } = useBoardParams();
  const desktop = useDesktop();
  const query = useQuery({
    queryKey: jobBoardKeys.list(user.id, filters),
    queryFn: ({ signal }) => getJobBoard(filters, signal),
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
    <section className="mx-auto w-full max-w-7xl space-y-6">
      <PageHeader title={t("title")} description={t("description")} />

      <FilterForm
        key={`${filters.search}\n${filters.location}\n${filters.type}\n${filters.level}\n${filters.salaryCurrency}\n${filters.minSalary}\n${filters.posted}\n${filters.sort}`}
        filters={filters}
      />

      {loading ? (
        <div
          role="status"
          className="lg:grid lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:items-start lg:gap-6"
        >
          <div className="space-y-3">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
          <div className="hidden space-y-4 rounded-xl border p-6 lg:block">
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
        <EmptyState title={t("pastEnd")} description="">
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
                  "divide-y rounded-xl border transition-opacity duration-[var(--duration-fast)] motion-reduce:transition-none",
                  switching && "opacity-60",
                )}
              >
                {page.items.map((posting) => (
                  <PostingCard
                    key={posting.id}
                    posting={posting}
                    filters={filters}
                    selected={posting.id === selected}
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
            {selected && (
              <aside
                aria-label={t("selected")}
                className="hidden rounded-xl border p-6 lg:sticky lg:top-6 lg:block lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto"
              >
                <MotionPresenceSwap swapKey={selected} y={6}>
                  <JobPostingDetail id={selected} variant="panel" />
                </MotionPresenceSwap>
              </aside>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

function PostingCard({
  posting,
  filters,
  selected,
}: {
  posting: BoardPosting;
  filters: BoardFilters;
  selected: boolean;
}) {
  const t = useTranslations("candidate.jobBoard");
  const fmt = useFormatters();
  const salary = salaryText(posting, fmt, t);
  const employmentType = useEmploymentType();
  const placeName = usePlaceName();
  const facts = [
    posting.employment_type && employmentType(posting.employment_type),
    levelText(posting.seniority_level, t),
    salary,
  ].filter(Boolean);
  return (
    <li
      aria-current={selected || undefined}
      className={cn(
        "group relative cursor-pointer p-4 transition-colors duration-[var(--duration-quick)] first:rounded-t-xl last:rounded-b-xl hover:bg-muted/30 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 motion-reduce:transition-none",
        selected &&
          "bg-brand-primary/10 before:absolute before:inset-y-3 before:left-0 before:w-0.5 before:rounded-full before:bg-brand-primary hover:bg-brand-primary/10",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">
            {/* The stretched link makes the whole card clickable with one tab stop. On wide screens a
                plain click opens the posting beside the list; below that it opens the posting page. */}
            <Link
              href={postingHref(posting.id, filters)}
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
                window.history.pushState(
                  null,
                  "",
                  `${routes.jobs}${boardSearch(filters, posting.id)}`,
                );
              }}
              className="cursor-pointer rounded-sm outline-none after:absolute after:inset-0 after:rounded-xl group-hover:underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {posting.title}
            </Link>
          </h2>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {posting.company_name && (
              <span className="inline-flex items-center gap-1.5 [overflow-wrap:anywhere]">
                <Building2 className="size-3.5 shrink-0" aria-hidden />
                {posting.company_name}
              </span>
            )}
            {posting.location && (
              <span className="inline-flex items-center gap-1.5 [overflow-wrap:anywhere]">
                <MapPin className="size-3.5 shrink-0" aria-hidden />
                {placeName(posting.location)}
              </span>
            )}
          </p>
        </div>
        <ChevronRight
          className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none lg:hidden"
          aria-hidden
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <ul
          aria-label={t("board.details")}
          className="flex flex-wrap gap-x-4 gap-y-1"
        >
          {facts.map((fact, i) => (
            <li
              key={i}
              className="text-muted-foreground tabular-nums [overflow-wrap:anywhere]"
            >
              {fact}
            </li>
          ))}
        </ul>
        <time
          dateTime={posting.published_at ?? posting.created_at}
          title={fullDate(posting.published_at ?? posting.created_at, fmt)}
          className="text-muted-foreground tabular-nums"
        >
          {publicationText(posting, fmt, t)}
        </time>
      </div>
    </li>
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
function FilterForm({ filters }: { filters: BoardFilters }) {
  const employmentType = useEmploymentType();
  const t = useTranslations("candidate.jobBoard.filters");
  const fmt = useFormatters();
  const [search, setSearch] = useState(filters.search);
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
    pushFilters({
      ...filters,
      search: search.trim(),
      page: 1,
    });
  };

  return (
    <form
      role="search"
      noValidate
      aria-label={t("form")}
      onSubmit={submit}
      className="space-y-3"
    >
      {/* Row 1: Unified VietnamWorks-style search capsule */}
      <div className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-card p-2 shadow-xs transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 sm:flex-row sm:items-center sm:rounded-full sm:p-1.5">
        <div className="relative flex-1">
          <label htmlFor="board-search" className="sr-only">
            {t("search.label")}
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id="board-search"
            type="search"
            placeholder={t("search.placeholder")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-10 border-0 bg-transparent pl-10 text-sm shadow-none focus-visible:ring-0"
            aria-invalid={searchTooLong}
            aria-describedby={searchTooLong ? "board-search-error" : undefined}
          />
        </div>

        <span
          aria-hidden
          className="hidden h-6 w-px shrink-0 bg-border sm:block"
        />

        <div className="relative sm:w-52">
          <label htmlFor="board-location" className="sr-only">
            {t("location.label")}
          </label>
          <MapPin
            className={cn(
              "pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2",
              filters.location
                ? "text-brand-primary-ink"
                : "text-muted-foreground",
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
              "h-10 rounded-full border-0 bg-transparent pl-9 text-sm hover:bg-muted/60 dark:bg-transparent dark:hover:bg-muted/60",
              filters.location
                ? "font-medium text-brand-primary-ink"
                : "text-muted-foreground",
            )}
          />
        </div>

        <Button
          type="submit"
          className="h-10 shrink-0 cursor-pointer rounded-full px-6 disabled:cursor-not-allowed"
          disabled={searchTooLong}
        >
          <Search className="size-4" aria-hidden />
          {t("submit")}
        </Button>
      </div>

      {searchTooLong && (
        <p
          id="board-search-error"
          role="alert"
          className="text-xs text-destructive"
        >
          {t("tooLong", { max: FILTER_MAX })}
        </p>
      )}

      {/* Row 2: Structured filter pills adapting real RoleCue posting attributes */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-muted/20 p-2.5">
        <Select
          value={filters.level || ALL_FILTER}
          onValueChange={(value) =>
            updateImmediate({
              level: value === ALL_FILTER ? "" : (value as BoardLevel),
            })
          }
        >
          <SelectTrigger
            aria-label={t("level.label")}
            className={cn(
              "h-9 w-auto min-w-36 cursor-pointer rounded-full bg-background text-xs font-medium data-[size=default]:h-9",
              filters.level &&
                "border-brand-primary/40 bg-brand-secondary/60 text-brand-secondary-foreground",
            )}
          >
            <SelectValue placeholder={t("level.all")} />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            <SelectItem value={ALL_FILTER}>{t("level.all")}</SelectItem>
            {BOARD_LEVELS.map((lvl) => (
              <SelectItem key={lvl} value={lvl}>
                {t(`level.${lvl}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.type || ALL_FILTER}
          onValueChange={(value) =>
            updateImmediate({ type: value === ALL_FILTER ? "" : value })
          }
        >
          <SelectTrigger
            aria-label={t("type.label")}
            className={cn(
              "h-9 w-auto min-w-36 cursor-pointer rounded-full bg-background text-xs font-medium data-[size=default]:h-9",
              filters.type &&
                "border-brand-primary/40 bg-brand-secondary/60 text-brand-secondary-foreground",
            )}
          >
            <SelectValue placeholder={t("type.all")} />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            <SelectItem value={ALL_FILTER}>{t("type.all")}</SelectItem>
            {BOARD_EMPLOYMENT_TYPES.map((typeOption) => (
              <SelectItem key={typeOption} value={typeOption}>
                {employmentType(typeOption)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={currency || ALL_FILTER}
          onValueChange={(value) =>
            updateImmediate(
              withSalaryCurrency(
                filters,
                value === ALL_FILTER ? "" : (value as SalaryCurrency),
              ),
            )
          }
        >
          <SelectTrigger
            aria-label={t("currency.label")}
            className={cn(
              "h-9 w-auto min-w-36 cursor-pointer rounded-full bg-background text-xs font-medium data-[size=default]:h-9",
              currency &&
                "border-brand-primary/40 bg-brand-secondary/60 text-brand-secondary-foreground",
            )}
          >
            <SelectValue placeholder={t("currency.all")} />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            <SelectItem value={ALL_FILTER}>{t("currency.all")}</SelectItem>
            {salaryCurrencies.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Amounts are compared in one currency only. Until it is chosen the control stays in its place, off,
            and says what it needs; its width is fixed so choosing a currency moves nothing. */}
        <Select
          value={currency ? filters.minSalary || ALL_FILTER : ""}
          disabled={!currency}
          onValueChange={(value) =>
            updateImmediate({ minSalary: value === ALL_FILTER ? "" : value })
          }
        >
          <SelectTrigger
            aria-label={t("salary.label")}
            className={cn(
              "h-9 w-44 cursor-pointer rounded-full bg-background text-xs font-medium disabled:border-dashed disabled:bg-transparent disabled:opacity-100 data-[size=default]:h-9",
              filters.minSalary &&
                "border-brand-primary/40 bg-brand-secondary/60 text-brand-secondary-foreground",
            )}
          >
            <SelectValue placeholder={t("salary.needsCurrency")} />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            <SelectItem value={ALL_FILTER}>{t("salary.all")}</SelectItem>
            {currency &&
              BOARD_SALARY_STEPS[currency].map((step) => (
                <SelectItem key={step} value={String(step)}>
                  {t("salary.from", {
                    amount: salaryAmount(step, currency, fmt),
                  })}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.posted || ALL_FILTER}
          onValueChange={(value) =>
            updateImmediate({
              posted: value === ALL_FILTER ? "" : (value as BoardPostedWindow),
            })
          }
        >
          <SelectTrigger
            aria-label={t("posted.label")}
            className={cn(
              "h-9 w-auto min-w-36 cursor-pointer rounded-full bg-background text-xs font-medium data-[size=default]:h-9",
              filters.posted &&
                "border-brand-primary/40 bg-brand-secondary/60 text-brand-secondary-foreground",
            )}
          >
            <SelectValue placeholder={t("posted.all")} />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            <SelectItem value={ALL_FILTER}>{t("posted.all")}</SelectItem>
            {BOARD_POSTED_WINDOWS.map((win) => (
              <SelectItem key={win} value={win}>
                {t(`posted.${win}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.sort}
          onValueChange={(value) =>
            updateImmediate({ sort: value as BoardSort })
          }
        >
          <SelectTrigger
            aria-label={t("sort.label")}
            className={cn(
              "h-9 w-auto min-w-36 cursor-pointer rounded-full bg-background text-xs font-medium data-[size=default]:h-9",
              filters.sort &&
                filters.sort !== "newest" &&
                "border-brand-primary/40 bg-brand-secondary/60 text-brand-secondary-foreground",
            )}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            <SelectItem value="newest">{t("sort.newest")}</SelectItem>
            <SelectItem
              value="salary_desc"
              disabled={!currency}
              className="data-disabled:opacity-70"
            >
              {currency ? t("sort.salary_desc") : t("sort.needsCurrency")}
            </SelectItem>
          </SelectContent>
        </Select>

        {hasTextFilters(filters) && (
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="ml-auto h-9 rounded-full px-3 text-xs text-muted-foreground hover:text-foreground"
          >
            <FilterLink filters={defaultBoardFilters}>
              <X className="size-3.5" aria-hidden />
              {t("clear")}
            </FilterLink>
          </Button>
        )}
      </div>
    </form>
  );
}
