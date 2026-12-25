"use client";
import { usePlaceName } from "@/features/locations/places";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";

import {
  Fragment,
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Briefcase,
  Check,
  ChevronsUpDown,
  Inbox,
  Layers,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  getPosting,
  jobPostingKeys,
} from "@/features/recruiter/job-postings/api/job-postings";
import {
  postingStageDot,
  postingStageOf,
} from "@/features/recruiter/job-postings/components/posting-status";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import {
  apiError,
  isAccessDenied,
} from "@/features/recruiter/job-postings/utils/api-error";
import { cn } from "@/lib/utils";
import {
  applicationKeys,
  listOwnApplications,
  listPostingApplications,
  listPostingOptions,
  POSTING_OPTION_STATUSES,
  POSTING_SEARCH_MAX,
} from "../api/applications";
import {
  applicationStatuses,
  type Application,
} from "../schemas/application-schema";
import {
  APPLICATION_PAGE_SIZE,
  SEARCH_MAX,
  applicationSearch,
  defaultApplicationFilters,
  defaultInterviewResultFilters,
  inboxHref,
  interviewResultHref,
  interviewResultsHref,
  interviewResultStatuses,
  parseApplicationFilters,
  parseInterviewResultFilters,
  type ApplicationFilters,
  type ApplicationStatusFilter,
} from "../utils/application-filters";
import { ApplicationStatus } from "./application-status";
import { formatSubmitted, isDeadlineMissed } from "../utils/application-dates";
import { useFormatters } from "@/lib/i18n/use-formatters";

const statusFilters: readonly ApplicationStatusFilter[] = [
  "all",
  ...applicationStatuses,
];
const ALL_POSTINGS = "all";
// Wide screens review beside the list; narrower ones open the Application's own page.
const SPLIT_VIEW = "(min-width: 1024px)";

export function isSplitView() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia(SPLIT_VIEW).matches
  );
}

// Whether the review panel can sit beside the list; false on the server and in older browsers.
export function useSplitView() {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const media = window.matchMedia(SPLIT_VIEW);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    isSplitView,
    () => false,
  );
}

// Filter changes update the URL with the History API instead of a route navigation, so the page
// is not re-rendered by the server and the current rows stay visible while the next page loads.
export function pushUrl(href: string) {
  window.history.pushState(null, "", href);
}

// A real link (open in new tab and copy link still work) whose plain click stays on the page.
function FilterLink({
  href,
  onClick,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  return (
    <Link
      {...props}
      href={href}
      scroll={false}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || modified(event)) return;
        event.preventDefault();
        pushUrl(href);
      }}
    />
  );
}

// The submitted date's <time> element, for the "Applied …" copy.
function submittedTime(iso: string) {
  return function SubmittedTime(chunks: ReactNode) {
    return (
      <time dateTime={iso} title={iso}>
        {chunks}
      </time>
    );
  };
}

function modified(event: MouseEvent) {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

// The list's filters and its page of Applications. The review inbox and the list share the query,
// so the panel can pick the next CV from the rows on screen without a second request.
export function useApplicationPage(
  postingId?: string,
  interviewResults = false,
) {
  const user = useSessionUser();
  const params = useSearchParams();
  const pathname = usePathname();
  const record: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    record[key] = values.length === 1 ? values[0] : values;
  }
  const filters = interviewResults
    ? parseInterviewResultFilters(record)
    : parseApplicationFilters(record);
  // The single-posting list takes its posting from the path, never from the URL filter.
  const scoped: ApplicationFilters = {
    ...filters,
    posting: postingId ? null : filters.posting,
  };
  const query = useQuery({
    queryKey: postingId
      ? applicationKeys.posting(user.id, postingId, scoped)
      : applicationKeys.own(user.id, scoped),
    queryFn: ({ signal }) =>
      postingId
        ? listPostingApplications(postingId, scoped, signal)
        : listOwnApplications(scoped, signal),
    refetchOnMount: "always",
    retry: false,
    // Keep showing the previous rows while another filter or page loads.
    placeholderData: keepPreviousData,
  });
  const href = (next: ApplicationFilters) =>
    interviewResults
      ? interviewResultsHref(next)
      : `${pathname}${applicationSearch(next)}`;
  return { filters: scoped, query, href };
}

// One posting's Applications, used on the posting's page. On wide screens a row opens the review
// inbox narrowed to this posting; on narrow ones it opens the Application's own page.
export function ApplicationList({ postingId }: { postingId: string }) {
  const router = useRouter();
  return (
    <div className="space-y-4">
      <ApplicationToolbar postingId={postingId} />
      <ApplicationResults
        postingId={postingId}
        onOpen={(application) =>
          router.push(
            inboxHref(
              { ...defaultApplicationFilters, posting: postingId },
              application.id,
            ),
          )
        }
      />
    </div>
  );
}

const stageDotClass: Record<ApplicationStatusFilter, string> = {
  all: "bg-foreground/50",
  pending: "bg-sky-500 dark:bg-sky-400",
  interview_eligible: "bg-amber-500 dark:bg-amber-400",
  interviewed: "bg-indigo-500 dark:bg-indigo-400",
  approved: "bg-emerald-500 dark:bg-emerald-400",
  rejected: "bg-rose-500 dark:bg-rose-400",
};

export function ApplicationToolbar({
  postingId,
  interviewResults = false,
}: {
  postingId?: string;
  interviewResults?: boolean;
}) {
  const t = useTranslations("recruiter.applications");
  const tCommon = useTranslations("common");
  const { filters, query, href } = useApplicationPage(
    postingId,
    interviewResults,
  );
  const statuses = interviewResults ? interviewResultStatuses : statusFilters;
  const total = query.data?.pagination.total;

  return (
    <div className="space-y-3">
      {/* ATS Pipeline Stage Tabs (Greenhouse / Lever / Ashby style) */}
      <div
        role="tablist"
        aria-label={t("toolbar.statusFilter")}
        className="flex flex-wrap items-center gap-1.5 border-b pb-3"
      >
        {statuses.map((status) => {
          const active = filters.status === status;
          const label =
            status === "all"
              ? tCommon("labels.all")
              : interviewResults && status === "interviewed"
                ? t("results.awaitingDecision")
                : t(`status.${status}`);
          return (
            <button
              key={status}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => pushUrl(href({ ...filters, status, page: 1 }))}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors max-sm:min-h-11",
                active
                  ? "border-foreground/20 bg-foreground text-background shadow-xs"
                  : "border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  active ? "bg-background" : stageDotClass[status],
                )}
              />
              <span>{label}</span>
              {active && total !== undefined && (
                <span className="ml-0.5 rounded-full bg-background/20 px-1.5 py-0.25 text-[11px] tabular-nums">
                  {total}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Compact Filter Row: Live Search + Job Posting Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchForm filters={filters} href={href} />
        {!postingId && <PostingFilter filters={filters} href={href} />}
      </div>
    </div>
  );
}

// Narrows the inbox to one of the Recruiter's postings that can take Applications. A searchable
// combobox (popover + cmdk): type to narrow by title or location, postings grouped by status.
const postingGroups = POSTING_OPTION_STATUSES;

function PostingFilter({
  filters,
  href,
}: {
  filters: ApplicationFilters;
  href: (filters: ApplicationFilters) => string;
}) {
  const t = useTranslations("recruiter.applications");
  const tStatus = useTranslations("recruiter.postings.status");
  const placeName = usePlaceName();
  const user = useSessionUser();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // The server does the matching; wait for a pause in typing before asking it.
  const [needle, setNeedle] = useState("");
  useEffect(() => {
    const next = search.trim();
    const timer = setTimeout(() => setNeedle(next), next ? 250 : 0);
    return () => clearTimeout(timer);
  }, [search]);
  const options = useQuery({
    queryKey: applicationKeys.postingOptionSearch(user.id, needle),
    queryFn: ({ signal }) => listPostingOptions(needle, signal),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const shown = options.data?.items ?? [];
  const total = options.data?.total ?? 0;
  const selectedId = filters.posting;
  // The selected posting may be outside the current results (another search, or past the first
  // page); its title then comes from the posting itself.
  const listed = shown.find((posting) => posting.id === selectedId);
  const selectedPosting = useQuery({
    queryKey: jobPostingKeys.detail(user.id, selectedId ?? ""),
    queryFn: ({ signal }) => getPosting(selectedId ?? "", signal),
    enabled: !!selectedId && !listed && !options.isPending,
    staleTime: 60_000,
    retry: false,
  });
  const label = selectedId
    ? (listed?.title ??
      selectedPosting.data?.title ??
      t("toolbar.selectedPosting"))
    : t("toolbar.allPostings");
  const typing = search.trim() !== needle || options.isPlaceholderData;
  const firstGroup = postingGroups.find((group) =>
    shown.some((posting) => posting.status === group),
  );

  const choose = (posting: string | null) => {
    setOpen(false);
    setSearch("");
    pushUrl(href({ ...filters, posting, page: 1 }));
  };

  return (
    <div className="relative w-full sm:w-72">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            id="application-posting"
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={t("facts.jobPosting")}
            title={label}
            className={cn(
              "h-9 w-full cursor-pointer justify-start gap-1.5 rounded-lg bg-background px-3 text-xs font-normal shadow-none transition-colors",
              selectedId &&
                "border-brand-primary/40 bg-brand-primary/10 text-brand-primary-ink hover:bg-brand-primary/15",
              selectedId ? "pr-14" : "pr-8",
            )}
          >
            <Briefcase
              aria-hidden
              className={cn(
                "size-3.5 shrink-0",
                selectedId ? "text-brand-primary-ink" : "text-muted-foreground",
              )}
            />
            <span className="truncate">{label}</span>
          </Button>
        </PopoverTrigger>
        <ChevronsUpDown
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <PopoverContent align="end" className="w-[min(26rem,92vw)] p-0">
          <Command shouldFilter={false}>
            <CommandInput
              maxLength={POSTING_SEARCH_MAX}
              aria-busy={typing || undefined}
              placeholder={t("toolbar.postingSearchPlaceholder")}
              value={search}
              onValueChange={setSearch}
            />
            <CommandList
              className={cn(
                "max-h-80 transition-opacity",
                typing && "opacity-60",
              )}
            >
              {options.isPending ? (
                <div role="status" className="space-y-1.5 p-2">
                  {Array.from({ length: 4 }, (_, i) => (
                    <Skeleton key={i} className="h-8 rounded-md" />
                  ))}
                  <span className="sr-only">
                    {t("toolbar.postingsLoading")}
                  </span>
                </div>
              ) : options.isError ? (
                <div
                  role="alert"
                  className="flex flex-col items-center gap-2 px-3 py-6 text-center text-xs"
                >
                  <span className="text-destructive">
                    {t("toolbar.postingsError")}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="cursor-pointer"
                    onClick={() => void options.refetch()}
                  >
                    {t("toolbar.postingsRetry")}
                  </Button>
                </div>
              ) : (
                <>
                  <CommandEmpty>{t("toolbar.postingsEmpty")}</CommandEmpty>
                  {/* Hidden while typing, so Enter picks the first matching posting. */}
                  {!search.trim() && (
                    <CommandGroup>
                      <CommandItem
                        value={ALL_POSTINGS}
                        onSelect={() => choose(null)}
                        className="cursor-pointer gap-2 py-2"
                      >
                        <Layers
                          aria-hidden
                          className="size-4 shrink-0 text-brand-primary-ink"
                        />
                        <span className="flex-1 truncate font-medium">
                          {t("toolbar.allPostings")}
                        </span>
                        <Check
                          aria-hidden
                          className={cn(
                            "size-4 shrink-0 text-brand-primary-ink",
                            selectedId ? "opacity-0" : "opacity-100",
                          )}
                        />
                      </CommandItem>
                    </CommandGroup>
                  )}
                  {postingGroups.map((group) => {
                    const items = shown.filter(
                      (posting) => posting.status === group,
                    );
                    if (items.length === 0) return null;
                    return (
                      <Fragment key={group}>
                        {(!search.trim() || group !== firstGroup) && (
                          <CommandSeparator />
                        )}
                        <CommandGroup
                          heading={
                            <span className="flex items-center justify-between">
                              <span>{tStatus(group)}</span>
                              <span className="tabular-nums">
                                {items.length}
                              </span>
                            </span>
                          }
                        >
                          {items.map((posting) => {
                            const stage = postingStageOf(
                              posting.status,
                              posting.review_submitted,
                              posting.interview_slot,
                              posting.review_withdrawn_at,
                            );
                            const active = posting.id === selectedId;
                            return (
                              <CommandItem
                                key={posting.id}
                                value={posting.id}
                                onSelect={() => choose(posting.id)}
                                title={posting.title}
                                className={cn(
                                  "cursor-pointer gap-2 py-2",
                                  active &&
                                    "bg-brand-primary/10 text-brand-primary-ink",
                                )}
                              >
                                <span
                                  aria-hidden
                                  className={cn(
                                    "size-2 shrink-0 rounded-full",
                                    postingStageDot[stage],
                                  )}
                                />
                                <span className="min-w-0 flex-1">
                                  <span
                                    className={cn(
                                      "block truncate",
                                      active && "font-medium",
                                    )}
                                  >
                                    {posting.title}
                                  </span>
                                  {posting.location && (
                                    <span className="block truncate text-[11px] text-muted-foreground">
                                      {placeName(posting.location)}
                                    </span>
                                  )}
                                </span>
                                <Check
                                  aria-hidden
                                  className={cn(
                                    "size-4 shrink-0 text-brand-primary-ink",
                                    active ? "opacity-100" : "opacity-0",
                                  )}
                                />
                              </CommandItem>
                            );
                          })}
                        </CommandGroup>
                      </Fragment>
                    );
                  })}
                  {total > shown.length && (
                    <p className="border-t px-3 py-2 text-center text-[11px] text-muted-foreground">
                      {t("toolbar.postingsMore", {
                        shown: shown.length,
                        total,
                      })}
                    </p>
                  )}
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selectedId && (
        <button
          type="button"
          onClick={() => choose(null)}
          aria-label={t("toolbar.clearPosting")}
          title={t("toolbar.clearPosting")}
          className="absolute top-1/2 right-7 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-brand-primary-ink transition-colors hover:bg-brand-primary/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  );
}

// The rows. With onSelect (the review inbox) a wide-screen click selects the row in place; with
// onOpen it hands the row to the caller. Narrow screens and modified clicks follow the link to the
// Application's own page.
export function ApplicationResults({
  postingId,
  selectedId,
  onSelect,
  onOpen,
  interviewResults = false,
}: {
  postingId?: string;
  selectedId?: string | null;
  onSelect?: (application: Application) => void;
  onOpen?: (application: Application) => void;
  interviewResults?: boolean;
}) {
  const t = useTranslations("recruiter.applications");
  const tCommon = useTranslations("common");
  const cache = useQueryClient();
  const { filters, query, href } = useApplicationPage(
    postingId,
    interviewResults,
  );
  const switching = query.isPlaceholderData;
  const denied = isAccessDenied(query.error);
  const notFound = apiError(query.error).status === 404;
  useEffect(() => {
    // A role or lock change shows up as 401/403; let the session gate re-check access.
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  const page = query.data;
  const total = page?.pagination.total ?? 0;
  const firstRow =
    total === 0 ? 0 : (filters.page - 1) * APPLICATION_PAGE_SIZE + 1;
  const lastRow = Math.min(filters.page * APPLICATION_PAGE_SIZE, total);
  const filtered =
    filters.status !== "all" || filters.search !== "" || !!filters.posting;
  const reset = interviewResults
    ? { ...defaultInterviewResultFilters, status: "all" as const }
    : defaultApplicationFilters;
  const handler = onSelect ?? onOpen;

  // Skeleton rows while a new tab or page loads, so the previous rows are not mistaken for it.
  if (query.isPending || switching)
    return (
      <div role="status" className="space-y-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
        <span className="sr-only">{t("list.loading")}</span>
      </div>
    );
  if (denied)
    return (
      <Notice role="alert" tone="locked" title={t("list.deniedTitle")}>
        <p className="text-muted-foreground">{t("list.deniedBody")}</p>
      </Notice>
    );
  if (notFound)
    return (
      <Notice role="alert" tone="locked" title={t("list.postingNotFoundTitle")}>
        <p className="text-muted-foreground">{t("list.postingNotFoundBody")}</p>
      </Notice>
    );
  if (query.isError)
    return (
      <ErrorState
        variant="compact"
        title={t("list.errorTitle")}
        description={tCommon("messages.tryAgainLater")}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
        retryLabel={tCommon("actions.tryAgain")}
      />
    );
  if (!page) return null;
  if (page.items.length === 0 && total > 0)
    return (
      <EmptyState title={t("list.pastEnd")} description="">
        <Button asChild variant="outline" className="mt-4 h-11">
          <FilterLink href={href({ ...filters, page: 1 })}>
            {tCommon("actions.firstPage")}
          </FilterLink>
        </Button>
      </EmptyState>
    );
  if (page.items.length === 0)
    return (
      <EmptyState
        icons={[Inbox]}
        title={
          filters.search
            ? t("list.emptySearch", { query: filters.search })
            : interviewResults
              ? t("results.empty")
              : t(`list.empty.${filters.status}`)
        }
        description=""
      >
        {filtered ? (
          <Button asChild variant="outline" className="mt-4 h-11">
            <FilterLink href={href(reset)}>{t("list.showAll")}</FilterLink>
          </Button>
        ) : !interviewResults ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t("list.emptyHint")}
          </p>
        ) : null}
      </EmptyState>
    );

  return (
    <div className="space-y-3">
      <ul
        aria-label={t("list.listLabel", {
          first: firstRow,
          last: lastRow,
          total,
        })}
        className="divide-y rounded-xl border bg-card"
      >
        {page.items.map((application) => (
          <ApplicationRow
            key={application.id}
            application={application}
            showPosting={!postingId && (!interviewResults || !filters.posting)}
            selected={application.id === selectedId}
            resultHref={
              interviewResults
                ? interviewResultHref(
                    application.job_posting_id,
                    application.id,
                    filters,
                  )
                : undefined
            }
            onActivate={
              handler
                ? (event) => {
                    if (event.defaultPrevented || modified(event)) return;
                    if (!isSplitView()) return;
                    event.preventDefault();
                    handler(application);
                  }
                : undefined
            }
          />
        ))}
      </ul>
      <nav
        aria-label={t("list.paginationLabel")}
        className="flex flex-wrap items-center justify-between gap-3 text-sm"
      >
        <p className="text-muted-foreground tabular-nums">
          {t("list.showing", { first: firstRow, last: lastRow, total })}
        </p>
        <div className="flex gap-2">
          <PageLink
            label={tCommon("actions.previous")}
            href={href({ ...filters, page: filters.page - 1 })}
            disabled={filters.page <= 1}
          />
          <PageLink
            label={tCommon("actions.next")}
            href={href({ ...filters, page: filters.page + 1 })}
            disabled={lastRow >= total}
          />
        </div>
      </nav>
    </div>
  );
}

const AVATAR_TONES = [
  "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  "bg-teal-500/15 text-teal-800 dark:text-teal-300",
  "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300",
] as const;

function avatarTone(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export function Initials({ name }: { name: string }) {
  const letters = name
    .split(/\s+/)
    .filter((part) => /\p{L}/u.test(part))
    .slice(0, 2)
    .map((part) => Array.from(part)[0].toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        avatarTone(name),
      )}
    >
      {letters || "?"}
    </span>
  );
}

function ApplicationRow({
  application,
  showPosting,
  selected,
  onActivate,
  resultHref,
}: {
  application: Application;
  showPosting: boolean;
  selected: boolean;
  onActivate?: (event: MouseEvent<HTMLAnchorElement>) => void;
  resultHref?: string;
}) {
  const t = useTranslations("recruiter.applications");
  const fmt = useFormatters();
  const { candidate } = application;
  const pending = application.status === "pending";
  const shownStatus = isDeadlineMissed(application)
    ? "rejected"
    : application.status;
  return (
    <li>
      <Link
        href={
          resultHref ??
          routes.recruiter.application(
            application.job_posting_id,
            application.id,
          )
        }
        scroll={Boolean(resultHref)}
        prefetch={resultHref ? false : undefined}
        aria-current={selected ? "true" : undefined}
        onClick={onActivate}
        className={cn(
          "flex items-start gap-3.5 border-l-2 border-l-transparent px-4 py-4 outline-none transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
          selected &&
            "border-l-rolecue-brand bg-rolecue-brand/[0.06] hover:bg-rolecue-brand/[0.09] dark:border-l-sky-400 dark:bg-sky-400/[0.08]",
        )}
      >
        <Initials name={candidate.name} />
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold text-foreground">
              {candidate.name}
            </span>
            <ApplicationStatus status={shownStatus} />
          </span>
          {showPosting && (
            <span className="block truncate text-xs font-medium text-foreground/80">
              {application.job_posting_title}
            </span>
          )}
          <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="min-w-0 truncate">
              {t.rich("row.applied", {
                date: formatSubmitted(application.submitted_at, fmt),
                time: submittedTime(application.submitted_at),
              })}
            </span>
            {pending && (
              <span className="shrink-0 font-semibold text-rolecue-brand dark:text-sky-400">
                {t("row.review")}
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

function PageLink({
  label,
  href,
  disabled,
}: {
  label: string;
  href: string;
  disabled: boolean;
}) {
  if (disabled)
    return (
      <Button variant="outline" className="h-9 rounded-full" disabled>
        {label}
      </Button>
    );
  return (
    <Button asChild variant="outline" className="h-9 rounded-full">
      <FilterLink href={href}>{label}</FilterLink>
    </Button>
  );
}

function SearchForm({
  filters,
  href,
}: {
  filters: ApplicationFilters;
  href: (filters: ApplicationFilters) => string;
}) {
  const t = useTranslations("recruiter.applications.toolbar");
  const [value, setValue] = useState(filters.search);
  // Follow changes that come from outside (for example Clear filters) without remounting the form,
  // which would drop focus while the recruiter is typing.
  const [seenSearch, setSeenSearch] = useState(filters.search);
  if (filters.search !== seenSearch) {
    setSeenSearch(filters.search);
    if (filters.search !== value.trim()) setValue(filters.search);
  }
  const tooLong = Array.from(value.trim()).length > SEARCH_MAX;

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed === filters.search || tooLong) return;
    const timer = setTimeout(() => {
      pushUrl(href({ ...filters, search: trimmed, page: 1 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [value, filters, href, tooLong]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (tooLong) return;
    pushUrl(href({ ...filters, search: value.trim(), page: 1 }));
  };
  return (
    <form
      role="search"
      noValidate
      aria-label={t("searchLabel")}
      onSubmit={submit}
      className="flex flex-1 flex-wrap items-center gap-2"
    >
      <label htmlFor="application-search" className="sr-only">
        {t("searchInputLabel")}
      </label>
      <div className="relative min-w-56 flex-1 sm:max-w-sm">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id="application-search"
          type="search"
          placeholder={t("searchPlaceholder")}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="h-9 w-full rounded-lg bg-background pr-8 pl-9 text-sm"
          aria-invalid={tooLong}
          aria-describedby={tooLong ? "application-search-error" : undefined}
        />
        {value && (
          <button
            type="button"
            aria-label={t("clearSearch")}
            onClick={() => {
              setValue("");
              pushUrl(href({ ...filters, search: "", page: 1 }));
            }}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
      {tooLong && (
        <p
          id="application-search-error"
          role="alert"
          className="w-full text-xs text-destructive"
        >
          {t("searchTooLong", { max: SEARCH_MAX })}
        </p>
      )}
    </form>
  );
}
