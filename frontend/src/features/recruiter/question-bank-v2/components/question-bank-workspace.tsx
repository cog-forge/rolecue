"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
  Columns3,
  RotateCcw,
  Plus,
  Search,
  Settings2,
  Tag,
} from "lucide-react";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import {
  bulkEdit,
  bulkRestore,
  getFieldOptions,
  getFields,
  parseRql,
  patchQuestion,
  qbankKeys,
  searchQuestions,
  setPinnedFields,
} from "../api/qbank2";
import type {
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
  setClause,
  toRql,
} from "../filters/ast";
import { ActiveFilterBar } from "../filters/active-filter-bar";
import { FilterPanel } from "../filters/filter-panel";
import { STATUS_CLASS } from "../utils/colors";

const DIFFICULTY_TEXT: Record<string, string> = {
  easy: "text-emerald-600 dark:text-emerald-400",
  medium: "text-amber-600 dark:text-amber-400",
  hard: "text-red-600 dark:text-red-400",
};
import { ArchiveDialog } from "./archive-dialog";
import { LabelChip } from "./label-chip";
import { LabelPicker } from "./label-picker";
import { QuestionPeek } from "./question-peek";
import { UsageBanner, useBankUsage } from "./usage-banner";

type ColumnKey =
  | "key"
  | "summary"
  | "status"
  | "labels"
  | "difficulty"
  | "level"
  | "type"
  | "used"
  | "updated";
const OPTIONAL_COLUMNS: ColumnKey[] = [
  "key",
  "status",
  "labels",
  "difficulty",
  "level",
  "type",
  "used",
  "updated",
];
const DEFAULT_COLUMNS: ColumnKey[] = ["status", "difficulty", "updated"];
const COLUMN_STORAGE = "qb2.columns.v3";
const NONE = "__none__";
const SORTABLE: Record<string, string> = {
  updated: "updated",
  created: "created",
  key: "key",
  used: "used",
};

const sameColumns = (a: ColumnKey[], b: ColumnKey[]) =>
  a.length === b.length && a.every((c) => b.includes(c));

function useColumns() {
  const [columns, setColumns] = useState<ColumnKey[]>(DEFAULT_COLUMNS);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(COLUMN_STORAGE) ?? "null") as
        ColumnKey[] | null;
      if (Array.isArray(raw))
        setColumns(raw.filter((c) => OPTIONAL_COLUMNS.includes(c)));
    } catch {
      /* keep defaults */
    }
  }, []);
  const update = (next: ColumnKey[]) => {
    setColumns(next);
    try {
      localStorage.setItem(COLUMN_STORAGE, JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  return [columns, update] as const;
}

export function QuestionBankWorkspace() {
  const t = useTranslations("qbank.list");
  const tStatus = useTranslations("qbank.status");
  const tDiff = useTranslations("qbank.difficulty");
  const tType = useTranslations("qbank.questionType");
  const user = useSessionUser();
  const cache = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const errorMessage = useApiErrorMessage();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "calendarDayTime");
  const usage = useBankUsage();

  // ---- URL state: filters are shareable and survive reload ----
  const filter = useMemo(() => decodeAst(params.get("f")), [params]);
  const sort = useMemo(() => decodeSort(params.get("sort")), [params]);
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
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );
  const setFilter = (f: FilterNode) => replace({ f: encodeAst(f) || null });

  const [textInput, setTextInput] = useState(urlText);
  useEffect(() => setTextInput(urlText), [urlText]);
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
  const [pageSize, setPageSizeState] = useState(25);
  useEffect(() => {
    const saved = Number(localStorage.getItem("qb2.pageSize"));
    if ([10, 25, 50, 100].includes(saved)) setPageSizeState(saved);
  }, []);
  const setPageSize = (n: number) => {
    setPageSizeState(n);
    try {
      localStorage.setItem("qb2.pageSize", String(n));
    } catch {
      /* private mode */
    }
    replace({ page: null });
  };
  const page = Math.max(1, Number(params.get("page")) || 1);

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
  useEffect(() => setSelected(new Set()), [pageRequest]);
  const selectedItems = items.filter((i) => selected.has(i.id));
  const allSelected =
    items.length > 0 && items.every((i) => selected.has(i.id));

  const [columns, setColumns] = useColumns();
  const showColumn = (c: ColumnKey) => columns.includes(c);

  // ---- basic panel or RQL ----
  const [mode, setMode] = useState<"basic" | "rql">("basic");
  const [rql, setRql] = useState("");
  const [rqlError, setRqlError] = useState<string | null>(null);

  const levelOptions = useQuery({
    queryKey: qbankKeys.options(user.id, "level", {}, ""),
    queryFn: ({ signal }) => getFieldOptions("level", {}, "", signal),
    staleTime: 300_000,
  });
  const labelNames = useQuery({
    queryKey: qbankKeys.options(user.id, "labels", {}, ""),
    queryFn: ({ signal }) => getFieldOptions("labels", {}, "", signal),
    staleTime: 60_000,
  });
  const nameLookup = useCallback(
    (field: string, value: string) => {
      if (field === "labels")
        return labelNames.data?.find((o) => o.id === value)?.label ?? value;
      if (field === "level")
        return levelOptions.data?.find((o) => o.id === value)?.label ?? value;
      return value;
    },
    [labelNames.data, levelOptions.data],
  );

  const openRql = () => {
    setRql(toRql(filter, sort, nameLookup));
    setRqlError(null);
    setMode("rql");
  };
  const runRql = useMutation({
    mutationFn: () => parseRql(rql),
    onSuccess: (res) => {
      setRqlError(null);
      const s = res.sort?.[0];
      replace({
        f: encodeAst(res.filter) || null,
        sort: s ? encodeSort(s) : null,
      });
    },
    onError: (e) => setRqlError(errorMessage(e)),
  });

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
  const refresh = () =>
    cache.invalidateQueries({ queryKey: qbankKeys.all(user.id) });
  const inline = useMutation({
    mutationFn: ({
      item,
      body,
    }: {
      item: WorkItem;
      body: Omit<PatchBody, "expected_updated_at">;
    }) =>
      patchQuestion(item.id, { ...body, expected_updated_at: item.updated_at }),
    onSuccess: () => void refresh(),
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
  const bulkDifficulty = useMutation({
    mutationFn: (difficulty: string | null) =>
      bulkEdit({
        items: selectedItems.map((i) => ({
          id: i.id,
          updated_at: i.updated_at,
        })),
        difficulty,
      }),
    onSuccess: () => void refresh(),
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
  const ariaSort = (key: string) =>
    sort?.field === SORTABLE[key]
      ? sort.dir === "asc"
        ? "ascending"
        : "descending"
      : "none";
  const bankFull = usage.level === "full";
  const filtered = clauseCount > 0 || !!urlText;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button asChild variant="outline" className={pillClass}>
              <Link href="/recruiter/question-bank/settings">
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
                <Link href="/recruiter/question-bank/new">
                  <Plus className="size-4" aria-hidden />
                  {t("create")}
                </Link>
              </Button>
            )}
          </>
        }
      />

      <UsageBanner />

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="active">
              {t("tabs.active", { count: counts?.active ?? 0 })}
            </TabsTrigger>
            <TabsTrigger value="ready">
              {t("tabs.ready", { count: counts?.ready ?? 0 })}
            </TabsTrigger>
            <TabsTrigger value="draft">
              {t("tabs.draft", { count: counts?.draft ?? 0 })}
            </TabsTrigger>
            <TabsTrigger value="archived">
              {t("tabs.archived", { count: counts?.archived ?? 0 })}
            </TabsTrigger>
          </TabsList>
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
            fields={fields}
            filter={filter}
            onChange={setFilter}
            onTogglePin={togglePin}
            rql={rql}
            onRqlChange={setRql}
            onRqlRun={() =>
              runRql.mutateAsync().then(
                () => true,
                () => false,
              )
            }
            onOpenRql={openRql}
            rqlError={rqlError}
            rqlRunning={runRql.isPending}
          />
        )}

        <div className="ml-auto flex items-center gap-1.5">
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
                className="cursor-pointer gap-2 font-semibold text-violet-700 focus:bg-violet-600 focus:text-white dark:text-violet-300"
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

      {!basic && (
        <p
          role="status"
          className="rounded-md border border-dashed p-2 text-sm text-muted-foreground"
        >
          {t("advancedNotice")}
        </p>
      )}

      {selected.size > 0 && (
        <div
          role="toolbar"
          aria-label={t("bulk.title")}
          className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-background p-2 shadow-sm"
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
          <Select
            onValueChange={(v) => bulkDifficulty.mutate(v === NONE ? null : v)}
          >
            <SelectTrigger
              size="sm"
              className="w-40"
              aria-label={t("bulk.setDifficulty")}
            >
              <SelectValue placeholder={t("bulk.setDifficulty")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("bulk.clearDifficulty")}</SelectItem>
              {(["easy", "medium", "hard"] as const).map((d) => (
                <SelectItem key={d} value={d}>
                  {tDiff(d)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
      )}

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
      ) : results.isLoading ? (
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
        <div className="overflow-x-auto rounded-xl border">
          <Table className="table-fixed">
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
                      className="font-medium hover:underline"
                      onClick={() => toggleSort("key")}
                    >
                      {t("columns.key")}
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
                      className="font-medium hover:underline"
                      onClick={() => toggleSort("used")}
                    >
                      {t("columns.used")}
                    </button>
                  </TableHead>
                )}
                {showColumn("updated") && (
                  <TableHead className="w-44" aria-sort={ariaSort("updated")}>
                    <button
                      type="button"
                      className="font-medium hover:underline"
                      onClick={() => toggleSort("updated")}
                    >
                      {t("columns.updated")}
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
                        className="line-clamp-2 w-full cursor-pointer text-left text-sm break-words hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
                        <Badge
                          className={cn("border-0", STATUS_CLASS[item.status])}
                        >
                          {tStatus(item.status)}
                        </Badge>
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
                          <span
                            className={cn(
                              "font-medium",
                              DIFFICULTY_TEXT[item.difficulty],
                            )}
                          >
                            {tDiff(item.difficulty as "easy")}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}
                    {showColumn("level") && (
                      <TableCell className="truncate text-sm">
                        {item.level_id ? (
                          (levelOptions.data?.find(
                            (l) => l.id === item.level_id,
                          )?.label ?? "—")
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}
                    {showColumn("type") && (
                      <TableCell className="text-sm">
                        {item.question_type
                          ? tType(item.question_type as "conceptual")
                          : "—"}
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-4 py-3">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              {t("pageSize")}
              <Select
                value={String(pageSize)}
                onValueChange={(v) => setPageSize(Number(v))}
              >
                <SelectTrigger
                  className="h-9 w-20 cursor-pointer border-violet-400/60 bg-violet-500/10 font-semibold text-violet-700 dark:text-violet-200"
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
