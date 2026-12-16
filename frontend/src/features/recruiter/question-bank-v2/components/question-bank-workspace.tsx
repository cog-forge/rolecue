"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { gooeyToast } from "goey-toast";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  RotateCcw,
  Plus,
  Search,
  Settings2,
  Tag,
} from "lucide-react";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import { MOTION_SPRING, MotionCollapse } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  bulkEdit,
  bulkRestore,
  getFields,
  patchQuestion,
  qbankKeys,
  searchQuestions,
  setPinnedFields,
  setPreferences,
} from "../api/qbank2";
import type {
  BankOption,
  BankPrefs,
  FieldDescriptor,
  FilterNode,
  PatchBody,
  SearchRequest,
  SortSpec,
  WorkItem,
} from "../api/types";
import {
  countClauses,
  clausesOf,
  decodeAst,
  fromClauses,
  decodeSort,
  encodeAst,
  encodeSort,
  getClause,
  isBasic,
  removeClause,
  selectableFields,
  setClause,
} from "../filters/ast";
import { ActiveFilterBar } from "../filters/active-filter-bar";
import { FilterPanel } from "../filters/filter-panel";
import { useBankOptions, useBankPrefs } from "../hooks/use-bank-options";
import { dotStyle } from "../utils/colors";
import {
  DEFAULT_COLUMNS,
  listColumns,
  OPTIONAL_COLUMNS,
  sameColumns,
  type ColumnKey,
} from "../utils/columns";
import { ArchiveDialog } from "./archive-dialog";
import { OptionChip } from "./option-chip";
import { LabelChip } from "./label-chip";
import { LabelPicker } from "./label-picker";
import { QuestionPeek } from "./question-peek";
import { ReusableBankCalibrationStrip } from "@/features/analytics/components/reusable-bank-calibration-strip";
import { SavedFiltersMenu } from "./saved-filters-menu";
import { UsageBanner, useBankUsage } from "./usage-banner";
import { routes } from "@/config/routes";

const NONE = "__none__";
const SORTABLE: Record<string, string> = {
  updated: "updated",
  created: "created",
  key: "key",
  used: "used",
};
const SORT_CHOICES = [
  "updated:desc",
  "updated:asc",
  "created:desc",
  "created:asc",
  "key:asc",
  "key:desc",
  "used:desc",
  "used:asc",
] as const;
const LEGACY_COLUMN_STORAGE = "qb2.columns.v3";
const LEGACY_PAGE_SIZE_STORAGE = "qb2.pageSize";

export function QuestionBankWorkspace() {
  const t = useTranslations("qbank.list");
  const bank = useBankOptions();
  const { prefs, loaded: prefsLoaded, settled: prefsSettled } = useBankPrefs();
  const user = useSessionUser();
  const cache = useQueryClient();
  const pathname = usePathname();
  const params = useSearchParams();
  const errorMessage = useApiErrorMessage();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "calendarDayTime");
  const usage = useBankUsage();

  // ---- URL state: filters are shareable and survive reload ----
  const filter = useMemo(() => decodeAst(params.get("f")), [params]);
  const urlSort = useMemo(() => decodeSort(params.get("sort")), [params]);
  const urlText = params.get("q") ?? "";
  const peek = params.get("peek");

  const replace = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      // Any change to what is listed starts again at page 1.
      if (!("page" in patch) && !("peek" in patch)) next.delete("page");
      const qs = next.toString();
      // The list is fetched client-side (React Query), so a filter change needs no server round trip. A
      // router.replace here re-requests the route and re-shows the segment's loading.tsx, which unmounted the
      // whole page (filter dialog included) and made it flash open and shut after "Apply". Next syncs
      // history.replaceState into useSearchParams, so the page re-renders in place. The state argument must stay
      // null: passing the router's own history.state makes Next skip that sync and the list never refetches.
      window.history.replaceState(
        null,
        "",
        qs ? `${pathname}?${qs}` : pathname,
      );
    },
    [params, pathname],
  );
  const setFilter = (f: FilterNode) => replace({ f: encodeAst(f) || null });

  const [textInput, setTextInput] = useState(urlText);
  const [prevUrlText, setPrevUrlText] = useState(urlText);
  if (prevUrlText !== urlText) {
    setPrevUrlText(urlText);
    setTextInput(urlText);
  }
  useEffect(() => {
    const id = setTimeout(() => {
      if (textInput.trim() !== urlText)
        replace({ q: textInput.trim() || null });
    }, 300);
    return () => clearTimeout(id);
  }, [textInput, urlText, replace]);

  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        e.key === "/" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "") &&
        !el?.isContentEditable
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- fields and results ----
  const fieldsQuery = useQuery({
    queryKey: qbankKeys.fields(user.id),
    queryFn: ({ signal }) => getFields(signal),
    staleTime: 5 * 60_000,
  });
  const fields = fieldsQuery.data ?? [];

  // A custom field that was deleted may still be in a bookmarked URL: drop those rules instead of failing the search.
  const unknownRule =
    fieldsQuery.isSuccess &&
    clausesOf(filter).some((c) => !fields.some((f) => f.key === c.field));
  useEffect(() => {
    if (!unknownRule) return;
    const known = new Set(fields.map((f) => f.key));
    replace({
      f:
        encodeAst(
          fromClauses(clausesOf(filter).filter((c) => known.has(c.field))),
        ) || null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unknownRule]);

  // ---- numbered pages: size is remembered, page lives in the URL, every visited page is cached ----
  const pageSize = prefs.view.page_size;
  const savePrefs = useMutation({
    mutationFn: (next: BankPrefs) => setPreferences(next),
    onMutate: (next) => {
      cache.setQueryData(qbankKeys.prefs(user.id), next);
    },
    onError: (e) => {
      gooeyToast.error(errorMessage(e));
      void cache.invalidateQueries({ queryKey: qbankKeys.prefs(user.id) });
    },
  });
  const setPageSize = (n: number) => {
    savePrefs.mutate({ ...prefs, view: { ...prefs.view, page_size: n } });
    replace({ page: null });
  };
  // One-time move of the columns and page size this browser remembered into the account's preferences.
  useEffect(() => {
    if (!prefsLoaded) return;
    try {
      const rawColumns = localStorage.getItem(LEGACY_COLUMN_STORAGE);
      const rawSize = Number(localStorage.getItem(LEGACY_PAGE_SIZE_STORAGE));
      if (rawColumns === null && !rawSize) return;
      localStorage.removeItem(LEGACY_COLUMN_STORAGE);
      localStorage.removeItem(LEGACY_PAGE_SIZE_STORAGE);
      const columns = JSON.parse(rawColumns ?? "null") as string[] | null;
      const view = { ...prefs.view };
      if (Array.isArray(columns)) view.columns = listColumns(columns);
      if ([10, 25, 50, 100].includes(rawSize)) view.page_size = rawSize;
      savePrefs.mutate({ ...prefs, view });
    } catch {
      /* unreadable storage: keep the account's preferences */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsLoaded]);
  const page = Math.max(1, Number(params.get("page")) || 1);

  // The account's default sort applies until a column header is clicked.
  const sort: SortSpec | undefined = useMemo(
    () =>
      urlSort ??
      (prefs.view.sort_field === "updated" && prefs.view.sort_dir === "desc"
        ? undefined
        : { field: prefs.view.sort_field, dir: prefs.view.sort_dir }),
    [urlSort, prefs.view.sort_field, prefs.view.sort_dir],
  );
  const request: SearchRequest = useMemo(
    () => ({
      filter,
      text: urlText || undefined,
      sort: sort ? [sort] : undefined,
    }),
    [filter, urlText, sort],
  );
  const pageRequest = useMemo(
    () => ({
      ...request,
      page: { limit: pageSize, offset: (page - 1) * pageSize },
    }),
    [request, page, pageSize],
  );
  const results = useQuery({
    queryKey: qbankKeys.search(user.id, pageRequest),
    queryFn: ({ signal }) => searchQuestions(pageRequest, signal),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    enabled: prefsSettled,
  });
  const items = useMemo(() => results.data?.items ?? [], [results.data]);
  const total = results.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  // The next page is fetched while the current one is read, so "Next" is instant.
  useEffect(() => {
    if (!results.data || page >= pages) return;
    const next = {
      ...request,
      page: { limit: pageSize, offset: page * pageSize },
    };
    void cache.prefetchQuery({
      queryKey: qbankKeys.search(user.id, next),
      queryFn: ({ signal }) => searchQuestions(next, signal),
      staleTime: 60_000,
    });
  }, [results.data, page, pages, pageSize, request, cache, user.id]);
  // A page past the end (rows deleted, filter narrowed) falls back to the last page.
  useEffect(() => {
    if (results.data && !results.isPlaceholderData && page > pages)
      replace({ page: pages > 1 ? String(pages) : null });
  }, [results.data, results.isPlaceholderData, page, pages, replace]);
  const counts = results.data?.counts;

  // ---- tabs are shortcuts for the status clause ----
  const statusClause = getClause(filter, "status");
  const tab = !statusClause
    ? "active"
    : statusClause.values.length === 1
      ? statusClause.values[0]
      : "custom";
  const setTab = (v: string) =>
    setFilter(
      v === "active"
        ? removeClause(filter, "status")
        : setClause(filter, { field: "status", op: "in", values: [v] }),
    );

  // ---- selection ----
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [prevPageRequest, setPrevPageRequest] = useState(pageRequest);
  if (prevPageRequest !== pageRequest) {
    setPrevPageRequest(pageRequest);
    setSelected(new Set());
  }
  const selectedItems = items.filter((i) => selected.has(i.id));
  const allSelected =
    items.length > 0 && items.every((i) => selected.has(i.id));

  const columns = useMemo(
    () => listColumns(prefs.view.columns),
    [prefs.view.columns],
  );
  const setColumns = (next: ColumnKey[]) =>
    savePrefs.mutate({ ...prefs, view: { ...prefs.view, columns: next } });
  const showColumn = (c: ColumnKey) => columns.includes(c);

  // ---- pinned fields ----
  const pin = useMutation({
    mutationFn: (keys: string[]) => setPinnedFields(keys),
    onMutate: (keys) => {
      cache.setQueryData<FieldDescriptor[]>(qbankKeys.fields(user.id), (old) =>
        old?.map((f) => ({ ...f, pinned: keys.includes(f.key) })),
      );
    },
    onError: (e) => {
      gooeyToast.error(errorMessage(e));
      void cache.invalidateQueries({ queryKey: qbankKeys.fields(user.id) });
    },
  });
  const togglePin = (key: string, pinned: boolean) => {
    const current = fields.filter((f) => f.pinned).map((f) => f.key);
    pin.mutate(
      pinned
        ? [...new Set([...current, key])]
        : current.filter((k) => k !== key),
    );
  };

  // ---- inline edits and bulk actions ----
  const refresh = (questionId?: string) =>
    invalidateQuestionBankCaches(
      cache,
      user.id,
      "items",
      questionId ? { questionId } : undefined,
    );
  const inline = useMutation({
    mutationFn: ({
      item,
      body,
    }: {
      item: WorkItem;
      body: Omit<PatchBody, "expected_updated_at">;
    }) =>
      patchQuestion(item.id, { ...body, expected_updated_at: item.updated_at }),
    onSuccess: (updated, vars) => {
      cache.setQueryData(qbankKeys.detail(user.id, vars.item.id), updated);
      cache.setQueryData(qbankKeys.detail(user.id, vars.item.key), updated);
      void refresh(vars.item.id);
    },
    onError: (e) => {
      gooeyToast.error(errorMessage(e));
      void refresh();
    },
  });

  const [archiveOpen, setArchiveOpen] = useState(false);
  const restoreMany = useMutation({
    mutationFn: () =>
      bulkRestore(
        selectedItems.map((i) => ({ id: i.id, updated_at: i.updated_at })),
      ),
    onSuccess: (res) => {
      const ok = res.items.filter((o) => o.outcome === "restored").length;
      const full = res.items.some((o) => o.outcome === "failed_capacity");
      const dup = res.items.filter(
        (o) => o.outcome === "failed_duplicate_active",
      ).length;
      void refresh();
      setSelected(new Set());
      if (ok) gooeyToast.success(t("restored", { count: ok }));
      if (full) gooeyToast.error(t("restoreFull"));
      if (dup) gooeyToast.error(t("restoreDuplicate", { count: dup }));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const bulkLabels = useMutation({
    mutationFn: (v: { add?: string[]; remove?: string[] }) =>
      bulkEdit({
        items: selectedItems.map((i) => ({
          id: i.id,
          updated_at: i.updated_at,
        })),
        add_labels: v.add,
        remove_labels: v.remove,
      }),
    onSuccess: (res) => {
      void refresh();
      const failed = res.items.filter((o) => o.outcome !== "updated").length;
      if (failed) gooeyToast.error(t("bulkSomeFailed", { count: failed }));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const bulkSet = useMutation({
    mutationFn: (v: {
      difficulty?: string | null;
      question_type?: string | null;
      status_key?: string | null;
    }) =>
      bulkEdit({
        items: selectedItems.map((i) => ({
          id: i.id,
          updated_at: i.updated_at,
        })),
        ...v,
      }),
    onSuccess: (res) => {
      void refresh();
      const failed = res.items.filter((o) => o.outcome !== "updated").length;
      if (failed) gooeyToast.error(t("bulkSomeFailed", { count: failed }));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const clauseCount = countClauses(filter);
  const basic = isBasic(filter);
  const toggleSort = (key: string) => {
    const field = SORTABLE[key];
    const next: SortSpec | undefined =
      sort?.field === field
        ? sort.dir === "desc"
          ? { field, dir: "asc" }
          : undefined
        : { field, dir: "desc" };
    replace({ sort: encodeSort(next) || null });
  };
  const sortValue = sort ? `${sort.field}:${sort.dir}` : "updated:desc";
  const sortIcon = (key: string) => {
    const on = sort?.field === SORTABLE[key];
    const Icon = !on ? ArrowUpDown : sort?.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <Icon
        className={cn(
          "size-3.5 shrink-0",
          on ? "text-brand-primary-ink" : "text-muted-foreground/60",
        )}
        aria-hidden
      />
    );
  };
  const ariaSort = (key: string) =>
    sort?.field === SORTABLE[key]
      ? sort.dir === "asc"
        ? "ascending"
        : "descending"
      : "none";
  const bankFull = usage.level === "full";
  const filtered = clauseCount > 0 || !!urlText;
  const tabsGroupId = useId();
  const reducedMotion = useReducedMotion();

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button asChild variant="outline" className={pillClass}>
              <Link href={routes.recruiter.questionBankSettings}>
                <Settings2 className="size-4" aria-hidden />
                {t("manage")}
              </Link>
            </Button>
            {bankFull ? (
              <Button className={pillClass} disabled title={t("createBlocked")}>
                <Plus className="size-4" aria-hidden />
                {t("create")}
              </Button>
            ) : (
              <Button asChild className={pillClass}>
                <Link href={routes.recruiter.questionBankNew}>
                  <Plus className="size-4" aria-hidden />
                  {t("create")}
                </Link>
              </Button>
            )}
          </>
        }
      />

      <UsageBanner />

      <ReusableBankCalibrationStrip />

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={tab} onValueChange={setTab} className="min-w-0 max-w-full">
          <LayoutGroup id={tabsGroupId}>
            <TabsList className="h-auto max-w-full flex-wrap justify-start gap-1 group-data-horizontal/tabs:h-auto">
              <TabsTrigger
                value="active"
                aria-controls={undefined}
                className="isolate flex-none cursor-pointer data-active:bg-transparent data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent"
              >
                {tab === "active" && (
                  <motion.span
                    aria-hidden="true"
                    layoutId="qbank-tab-pill"
                    transition={reducedMotion ? { duration: 0 } : MOTION_SPRING}
                    className="pointer-events-none absolute inset-0 -z-10 rounded-md border border-transparent bg-background shadow-sm dark:border-input dark:bg-input/30"
                  />
                )}
                {t("tabs.active", { count: counts?.active ?? 0 })}
              </TabsTrigger>
              {bank.list("status").map((o) => (
                <TabsTrigger
                  key={o.key}
                  value={o.key}
                  aria-controls={undefined}
                  className="isolate flex-none cursor-pointer gap-1.5 data-active:bg-transparent data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent"
                >
                  {tab === o.key && (
                    <motion.span
                      aria-hidden="true"
                      layoutId="qbank-tab-pill"
                      transition={
                        reducedMotion ? { duration: 0 } : MOTION_SPRING
                      }
                      className="pointer-events-none absolute inset-0 -z-10 rounded-md border border-transparent bg-background shadow-sm dark:border-input dark:bg-input/30"
                    />
                  )}
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={dotStyle(o.color)}
                    aria-hidden
                  />
                  {t("tabs.named", {
                    name: bank.nameOf(o),
                    count: counts?.[o.key] ?? 0,
                  })}
                </TabsTrigger>
              ))}
            </TabsList>
          </LayoutGroup>
        </Tabs>
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            ref={searchRef}
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            className="pl-8"
            maxLength={200}
          />
        </div>
        {fields.length > 0 && (
          <FilterPanel
            variant="dialog"
            fields={selectableFields(fields, filter)}
            filter={filter}
            onChange={setFilter}
            onTogglePin={togglePin}
          />
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <SavedFiltersMenu
            filter={filter}
            sort={sort}
            columns={columns}
            onApply={(sf) => {
              const s = sf.sort?.[0];
              replace({
                f: encodeAst(sf.filter) || null,
                sort: s ? encodeSort(s) : null,
              });
              if (sf.columns.length > 0) {
                const nextCols = listColumns(sf.columns);
                if (!sameColumns(columns, nextCols)) setColumns(nextCols);
              }
            }}
          />
          <Select
            value={sortValue}
            onValueChange={(v) =>
              replace({ sort: v === "updated:desc" ? null : v })
            }
          >
            <SelectTrigger
              size="sm"
              className="h-8 w-auto min-w-40 cursor-pointer gap-1.5"
              aria-label={t("sort.label")}
            >
              <ArrowUpDown className="size-4" aria-hidden />
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {SORT_CHOICES.map((c) => (
                <SelectItem key={c} value={c}>
                  {t(`sort.${c.replace(":", "_")}` as "sort.updated_desc")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5">
                <Columns3 className="size-4" aria-hidden />
                {t("columns.title")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {OPTIONAL_COLUMNS.map((c) => (
                <DropdownMenuCheckboxItem
                  key={c}
                  checked={columns.includes(c)}
                  onCheckedChange={(on) =>
                    setColumns(
                      on
                        ? OPTIONAL_COLUMNS.filter(
                            (x) => x === c || columns.includes(x),
                          )
                        : columns.filter((x) => x !== c),
                    )
                  }
                  onSelect={(e) => e.preventDefault()}
                >
                  {t(`columns.${c}` as "columns.key")}
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="cursor-pointer gap-2 font-semibold text-brand-primary-ink focus:bg-brand-primary focus:text-white "
                disabled={sameColumns(columns, DEFAULT_COLUMNS)}
                onSelect={() => setColumns(DEFAULT_COLUMNS)}
              >
                <RotateCcw className="size-4" aria-hidden />
                {t("columns.reset")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <MotionCollapse open={!basic}>
        <p
          role="status"
          className="rounded-md border border-dashed p-2 text-sm text-muted-foreground"
        >
          {t("advancedNotice")}
        </p>
      </MotionCollapse>

      <MotionCollapse open={selected.size > 0} className="sticky top-2 z-10">
        <div
          role="toolbar"
          aria-label={t("bulk.title")}
          className="flex flex-wrap items-center gap-2 rounded-xl border bg-background p-2 shadow-sm"
        >
          <span className="px-1 text-sm font-medium tabular-nums">
            {t("bulk.selected", { count: selected.size })}
          </span>
          <LabelPicker
            value={[]}
            onChange={(ids) => bulkLabels.mutate({ add: ids })}
          >
            <Button size="sm" variant="outline" className="gap-1.5">
              <Tag className="size-4" aria-hidden />
              {t("bulk.addLabel")}
            </Button>
          </LabelPicker>
          <LabelPicker
            value={[]}
            onChange={(ids) => bulkLabels.mutate({ remove: ids })}
          >
            <Button size="sm" variant="outline">
              {t("bulk.removeLabel")}
            </Button>
          </LabelPicker>
          {tab !== "archived" &&
            bank.pickable("status").some((o) => !o.system) && (
              <BulkSelect
                label={t("bulk.setStatus")}
                clearLabel={t("bulk.autoStatus")}
                options={bank.pickable("status").filter((o) => !o.system)}
                nameOf={bank.nameOf}
                onPick={(v) => bulkSet.mutate({ status_key: v })}
              />
            )}
          <BulkSelect
            label={t("bulk.setDifficulty")}
            clearLabel={t("bulk.clearDifficulty")}
            options={bank.pickable("difficulty")}
            nameOf={bank.nameOf}
            onPick={(v) => bulkSet.mutate({ difficulty: v })}
          />
          <BulkSelect
            label={t("bulk.setType")}
            clearLabel={t("bulk.clearType")}
            options={bank.pickable("question_type")}
            nameOf={bank.nameOf}
            onPick={(v) => bulkSet.mutate({ question_type: v })}
          />
          {tab === "archived" ? (
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => restoreMany.mutate()}
              disabled={restoreMany.isPending}
            >
              <ArchiveRestore className="size-4" aria-hidden />
              {t("bulk.restore")}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setArchiveOpen(true)}
            >
              <Archive className="size-4" aria-hidden />
              {t("bulk.archive")}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => setSelected(new Set())}
          >
            {t("bulk.clear")}
          </Button>
        </div>
      </MotionCollapse>

      {clauseCount > 0 && (
        <ActiveFilterBar fields={fields} filter={filter} onChange={setFilter} />
      )}

      <div
        className="flex items-center justify-between text-sm text-muted-foreground"
        aria-live="polite"
      >
        <span>{t("resultCount", { count: total })}</span>
        {clauseCount > 0 && (
          <span>{t("filtersActive", { count: clauseCount })}</span>
        )}
      </div>

      {results.isError ? (
        <ErrorState
          title={t("loadFailed")}
          description={errorMessage(results.error)}
          onRetry={() => void results.refetch()}
        />
      ) : results.isPending ? (
        <div className="space-y-2" aria-busy>
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title={filtered ? t("emptyFiltered") : t("empty")}
          description={filtered ? t("emptyFilteredHint") : t("emptyHint")}
          action={
            filtered
              ? {
                  label: t("clearFilters"),
                  variant: "outline",
                  onClick: () => replace({ f: null, q: null, sort: null }),
                }
              : undefined
          }
        />
      ) : (
        <div
          key={`${tab}-${page}`}
          className="overflow-x-auto rounded-xl border motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"
        >
          <Table className="min-w-[46rem] table-fixed [&_td]:px-3 [&_td]:py-3 [&_th]:px-3">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label={t("selectAll")}
                    checked={allSelected}
                    onCheckedChange={(on) =>
                      setSelected(
                        on ? new Set(items.map((i) => i.id)) : new Set(),
                      )
                    }
                  />
                </TableHead>
                {showColumn("key") && (
                  <TableHead className="w-24" aria-sort={ariaSort("key")}>
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1 py-1 font-medium hover:underline"
                      onClick={() => toggleSort("key")}
                    >
                      {t("columns.key")}
                      {sortIcon("key")}
                    </button>
                  </TableHead>
                )}
                <TableHead>{t("columns.summary")}</TableHead>
                {showColumn("status") && (
                  <TableHead className="w-28">{t("columns.status")}</TableHead>
                )}
                {showColumn("labels") && (
                  <TableHead className="w-56">{t("columns.labels")}</TableHead>
                )}
                {showColumn("difficulty") && (
                  <TableHead className="w-28">
                    {t("columns.difficulty")}
                  </TableHead>
                )}
                {showColumn("level") && (
                  <TableHead className="w-28">{t("columns.level")}</TableHead>
                )}
                {showColumn("type") && (
                  <TableHead className="w-36">{t("columns.type")}</TableHead>
                )}
                {showColumn("used") && (
                  <TableHead className="w-20" aria-sort={ariaSort("used")}>
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1 py-1 font-medium hover:underline"
                      onClick={() => toggleSort("used")}
                    >
                      {t("columns.used")}
                      {sortIcon("used")}
                    </button>
                  </TableHead>
                )}
                {showColumn("updated") && (
                  <TableHead className="w-44" aria-sort={ariaSort("updated")}>
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1 py-1 font-medium hover:underline"
                      onClick={() => toggleSort("updated")}
                    >
                      {t("columns.updated")}
                      {sortIcon("updated")}
                    </button>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const archived = item.status === "archived";
                return (
                  <TableRow
                    key={item.id}
                    data-state={selected.has(item.id) ? "selected" : undefined}
                    className="cursor-pointer [&_td]:cursor-pointer"
                    onClick={() => replace({ peek: item.key })}
                  >
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        aria-label={t("selectRow", { key: item.key })}
                        checked={selected.has(item.id)}
                        onCheckedChange={(on) => {
                          const next = new Set(selected);
                          if (on) next.add(item.id);
                          else next.delete(item.id);
                          setSelected(next);
                        }}
                      />
                    </TableCell>
                    {showColumn("key") && (
                      <TableCell>
                        <Link
                          href={`/recruiter/question-bank/${item.key}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-mono text-xs underline-offset-2 hover:underline"
                        >
                          {item.key}
                        </Link>
                      </TableCell>
                    )}
                    <TableCell className="overflow-hidden">
                      <button
                        type="button"
                        title={item.content}
                        className="line-clamp-2 w-full cursor-pointer py-1 text-left text-sm [overflow-wrap:anywhere] whitespace-normal hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        onClick={(e) => {
                          e.stopPropagation();
                          replace({ peek: item.key });
                        }}
                      >
                        {item.content}
                      </button>
                    </TableCell>
                    {showColumn("status") && (
                      <TableCell>
                        <OptionChip
                          name={bank.label("status", item.status)}
                          color={bank.color("status", item.status)}
                        />
                      </TableCell>
                    )}
                    {showColumn("labels") && (
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1 overflow-hidden">
                          {item.labels.slice(0, 3).map((l) => (
                            <LabelChip
                              key={l.id}
                              name={l.name}
                              color={l.color}
                            />
                          ))}
                          {item.labels.length > 3 && (
                            <span className="text-xs text-muted-foreground">
                              +{item.labels.length - 3}
                            </span>
                          )}
                        </div>
                      </TableCell>
                    )}
                    {showColumn("difficulty") && (
                      <TableCell className="text-sm">
                        {item.difficulty ? (
                          <OptionChip
                            name={bank.label("difficulty", item.difficulty)}
                            color={bank.color("difficulty", item.difficulty)}
                          />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}
                    {showColumn("level") && (
                      <TableCell className="truncate text-sm">
                        {item.level_id ? (
                          <OptionChip
                            name={
                              item.level_name ??
                              bank.label("seniority", item.level_id)
                            }
                            color={bank.color("seniority", item.level_id)}
                          />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}
                    {showColumn("type") && (
                      <TableCell className="text-sm">
                        {item.question_type ? (
                          <OptionChip
                            name={bank.label(
                              "question_type",
                              item.question_type,
                            )}
                            color={bank.color(
                              "question_type",
                              item.question_type,
                            )}
                          />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}
                    {showColumn("used") && (
                      <TableCell className="text-sm tabular-nums">
                        {item.import_count}
                      </TableCell>
                    )}
                    {showColumn("updated") && (
                      <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                        {dateTime(item.updated_at)}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-3 py-2">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              {t("pageSize")}
              <Select
                value={String(pageSize)}
                onValueChange={(v) => setPageSize(Number(v))}
              >
                <SelectTrigger
                  className="h-8 w-20 cursor-pointer border-brand-primary/60 bg-brand-primary/10 font-semibold text-brand-primary-ink "
                  aria-label={t("pageSize")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[10, 25, 50, 100].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <DataTablePagination
              offset={(page - 1) * pageSize}
              pageSize={pageSize}
              total={total}
              disabled={results.isPlaceholderData}
              onPageChange={(p) => replace({ page: p > 1 ? String(p) : null })}
              label={t("pagination")}
            />
          </div>
        </div>
      )}

      <ArchiveDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        items={selectedItems}
        onDone={() => setSelected(new Set())}
      />
      <QuestionPeek
        questionRef={peek}
        onClose={() => replace({ peek: null })}
      />
    </div>
  );
}

// A "set this value for every selected question" picker. Choosing a value applies it at once; the first entry clears it.
function BulkSelect({
  label,
  clearLabel,
  options,
  nameOf,
  onPick,
}: {
  label: string;
  clearLabel: string;
  options: BankOption[];
  nameOf: (o: BankOption) => string;
  onPick: (value: string | null) => void;
}) {
  return (
    <Select onValueChange={(v) => onPick(v === NONE ? null : v)} value="">
      <SelectTrigger
        size="sm"
        className="w-40 cursor-pointer"
        aria-label={label}
      >
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{clearLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.key} value={o.key}>
            <span className="flex items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={dotStyle(o.color)}
                aria-hidden
              />
              {nameOf(o)}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
