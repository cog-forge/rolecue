"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { Archive, ArchiveRestore, Bookmark, Columns3, Plus, Search, Settings2, Tag } from "lucide-react";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import {
  bulkEdit,
  bulkRestore,
  createSavedFilter,
  deleteSavedFilter,
  getFieldOptions,
  getFields,
  listSavedFilters,
  parseRql,
  patchQuestion,
  qbankKeys,
  searchQuestions,
  setPinnedFields,
  updateSavedFilter,
} from "../api/qbank2";
import type { FieldDescriptor, FilterNode, PatchBody, SearchRequest, SortSpec, WorkItem } from "../api/types";
import {
  countClauses,
  decodeAst,
  decodeSort,
  encodeAst,
  encodeSort,
  getClause,
  isBasic,
  removeClause,
  setClause,
  toRql,
} from "../filters/ast";
import { FilterBar } from "../filters/filter-bar";
import { RqlEditor } from "../filters/rql-editor";
import { STATUS_CLASS } from "../utils/colors";
import { ArchiveDialog } from "./archive-dialog";
import { LabelChip } from "./label-chip";
import { LabelPicker } from "./label-picker";
import { QuestionPeek } from "./question-peek";
import { UsageBanner, useBankUsage } from "./usage-banner";

type ColumnKey = "key" | "summary" | "status" | "labels" | "difficulty" | "level" | "type" | "used" | "updated";
const OPTIONAL_COLUMNS: ColumnKey[] = ["key", "status", "labels", "difficulty", "level", "type", "used", "updated"];
const DEFAULT_COLUMNS: ColumnKey[] = ["key", "status", "labels", "difficulty", "level", "updated"];
const COLUMN_STORAGE = "qb2.columns";
const NONE = "__none__";
const SORTABLE: Record<string, string> = { updated: "updated", created: "created", key: "key", used: "used" };

function useColumns() {
  const [columns, setColumns] = useState<ColumnKey[]>(DEFAULT_COLUMNS);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(COLUMN_STORAGE) ?? "null") as ColumnKey[] | null;
      if (Array.isArray(raw)) setColumns(raw.filter((c) => OPTIONAL_COLUMNS.includes(c)));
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
      if (textInput.trim() !== urlText) replace({ q: textInput.trim() || null });
    }, 300);
    return () => clearTimeout(id);
  }, [textInput, urlText, replace]);

  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "") && !el?.isContentEditable) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- fields and results ----
  const fieldsQuery = useQuery({ queryKey: qbankKeys.fields(user.id), queryFn: ({ signal }) => getFields(signal) });
  const fields = fieldsQuery.data ?? [];

  const request: SearchRequest = useMemo(
    () => ({ filter, text: urlText || undefined, sort: sort ? [sort] : undefined }),
    [filter, urlText, sort],
  );
  const results = useInfiniteQuery({
    queryKey: qbankKeys.search(user.id, request),
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) => searchQuestions({ ...request, page: { limit: 50, cursor: pageParam || undefined } }, signal),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: (prev) => prev,
  });
  const items = useMemo(() => results.data?.pages.flatMap((p) => p.items) ?? [], [results.data]);
  const counts = results.data?.pages[0]?.counts;
  const total = results.data?.pages[0]?.total ?? 0;

  // ---- tabs are shortcuts for the status clause ----
  const statusClause = getClause(filter, "status");
  const tab = !statusClause ? "active" : statusClause.values.length === 1 ? statusClause.values[0] : "custom";
  const setTab = (v: string) =>
    setFilter(v === "active" ? removeClause(filter, "status") : setClause(filter, { field: "status", op: "in", values: [v] }));

  // ---- selection ----
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useEffect(() => setSelected(new Set()), [request]);
  const selectedItems = items.filter((i) => selected.has(i.id));
  const allSelected = items.length > 0 && items.every((i) => selected.has(i.id));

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
      if (field === "labels") return labelNames.data?.find((o) => o.id === value)?.label ?? value;
      if (field === "level") return levelOptions.data?.find((o) => o.id === value)?.label ?? value;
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
      replace({ f: encodeAst(res.filter) || null, sort: s ? encodeSort(s) : null });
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
    pin.mutate(pinned ? [...new Set([...current, key])] : current.filter((k) => k !== key));
  };

  // ---- inline edits and bulk actions ----
  const refresh = () => cache.invalidateQueries({ queryKey: qbankKeys.all(user.id) });
  const inline = useMutation({
    mutationFn: ({ item, body }: { item: WorkItem; body: Omit<PatchBody, "expected_updated_at"> }) =>
      patchQuestion(item.id, { ...body, expected_updated_at: item.updated_at }),
    onSuccess: () => void refresh(),
    onError: (e) => {
      gooeyToast.error(errorMessage(e));
      void refresh();
    },
  });

  const [archiveOpen, setArchiveOpen] = useState(false);
  const restoreMany = useMutation({
    mutationFn: () => bulkRestore(selectedItems.map((i) => ({ id: i.id, updated_at: i.updated_at }))),
    onSuccess: (res) => {
      const ok = res.items.filter((o) => o.outcome === "restored").length;
      const full = res.items.some((o) => o.outcome === "failed_capacity");
      const dup = res.items.filter((o) => o.outcome === "failed_duplicate_active").length;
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
        items: selectedItems.map((i) => ({ id: i.id, updated_at: i.updated_at })),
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
      bulkEdit({ items: selectedItems.map((i) => ({ id: i.id, updated_at: i.updated_at })), difficulty }),
    onSuccess: () => void refresh(),
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  // ---- saved filters ----
  const saved = useQuery({ queryKey: qbankKeys.saved(user.id), queryFn: () => listSavedFilters() });
  const [saveName, setSaveName] = useState("");
  const saveFilter = useMutation({
    mutationFn: () => createSavedFilter({ name: saveName.trim(), filter, sort: sort ? [sort] : [], columns }),
    onSuccess: () => {
      setSaveName("");
      void cache.invalidateQueries({ queryKey: qbankKeys.saved(user.id) });
      gooeyToast.success(t("savedFilterCreated"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const removeSaved = useMutation({
    mutationFn: (id: string) => deleteSavedFilter(id),
    onSuccess: () => void cache.invalidateQueries({ queryKey: qbankKeys.saved(user.id) }),
  });
  const starSaved = useMutation({
    mutationFn: (v: { id: string; star: boolean }) => updateSavedFilter(v.id, { is_starred: v.star }),
    onSuccess: () => void cache.invalidateQueries({ queryKey: qbankKeys.saved(user.id) }),
  });

  const clauseCount = countClauses(filter);
  const basic = isBasic(filter);
  const toggleSort = (key: string) => {
    const field = SORTABLE[key];
    const next: SortSpec | undefined =
      sort?.field === field ? (sort.dir === "desc" ? { field, dir: "asc" } : undefined) : { field, dir: "desc" };
    replace({ sort: encodeSort(next) || null });
  };
  const ariaSort = (key: string) => (sort?.field === SORTABLE[key] ? (sort.dir === "asc" ? "ascending" : "descending") : "none");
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
            <TabsTrigger value="active">{t("tabs.active", { count: counts?.active ?? 0 })}</TabsTrigger>
            <TabsTrigger value="ready">{t("tabs.ready", { count: counts?.ready ?? 0 })}</TabsTrigger>
            <TabsTrigger value="draft">{t("tabs.draft", { count: counts?.draft ?? 0 })}</TabsTrigger>
            <TabsTrigger value="archived">{t("tabs.archived", { count: counts?.archived ?? 0 })}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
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

        <div className="ml-auto flex items-center gap-1.5">
          <Tabs value={mode} onValueChange={(v) => (v === "rql" ? openRql() : setMode("basic"))}>
            <TabsList>
              <TabsTrigger value="basic">{t("modes.basic")}</TabsTrigger>
              <TabsTrigger value="rql">{t("modes.rql")}</TabsTrigger>
            </TabsList>
          </Tabs>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5">
                <Bookmark className="size-4" aria-hidden />
                {t("saved.title")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel>{t("saved.title")}</DropdownMenuLabel>
              {(saved.data ?? []).length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">{t("saved.empty")}</p>}
              {(saved.data ?? []).map((f) => (
                <div key={f.id} className="flex items-center gap-1 px-1">
                  <DropdownMenuItem
                    className="min-w-0 flex-1"
                    onSelect={() => replace({ f: encodeAst(f.filter) || null, sort: f.sort?.[0] ? encodeSort(f.sort[0]) : null })}
                  >
                    <span className="truncate">
                      {f.is_starred ? "★ " : ""}
                      {f.name}
                    </span>
                  </DropdownMenuItem>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={f.is_starred ? t("saved.unstar") : t("saved.star")}
                    onClick={() => starSaved.mutate({ id: f.id, star: !f.is_starred })}
                  >
                    ★
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={t("saved.delete")} onClick={() => removeSaved.mutate(f.id)}>
                    ×
                  </Button>
                </div>
              ))}
              <DropdownMenuSeparator />
              <form
                className="flex gap-1.5 p-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (saveName.trim()) saveFilter.mutate();
                }}
              >
                <Input
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder={t("saved.namePlaceholder")}
                  className="h-8"
                  maxLength={60}
                  aria-label={t("saved.namePlaceholder")}
                />
                <Button size="sm" type="submit" disabled={!saveName.trim() || saveFilter.isPending}>
                  {t("saved.save")}
                </Button>
              </form>
            </DropdownMenuContent>
          </DropdownMenu>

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
                  onCheckedChange={(on) => setColumns(on ? OPTIONAL_COLUMNS.filter((x) => x === c || columns.includes(x)) : columns.filter((x) => x !== c))}
                  onSelect={(e) => e.preventDefault()}
                >
                  {t(`columns.${c}` as "columns.key")}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {mode === "basic" ? (
        <>
          {!basic && (
            <p role="status" className="rounded-md border border-dashed p-2 text-sm text-muted-foreground">
              {t("advancedNotice")}{" "}
              <Button variant="link" className="h-auto p-0" onClick={openRql}>
                {t("editInRql")}
              </Button>
            </p>
          )}
          {basic && fields.length > 0 && <FilterBar fields={fields} filter={filter} onChange={setFilter} onTogglePin={togglePin} />}
        </>
      ) : (
        <RqlEditor value={rql} onChange={setRql} onRun={() => runRql.mutate()} error={rqlError} running={runRql.isPending} />
      )}

      {selected.size > 0 && (
        <div
          role="toolbar"
          aria-label={t("bulk.title")}
          className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-background p-2 shadow-sm"
        >
          <span className="px-1 text-sm font-medium tabular-nums">{t("bulk.selected", { count: selected.size })}</span>
          <LabelPicker value={[]} onChange={(ids) => bulkLabels.mutate({ add: ids })}>
            <Button size="sm" variant="outline" className="gap-1.5">
              <Tag className="size-4" aria-hidden />
              {t("bulk.addLabel")}
            </Button>
          </LabelPicker>
          <LabelPicker value={[]} onChange={(ids) => bulkLabels.mutate({ remove: ids })}>
            <Button size="sm" variant="outline">
              {t("bulk.removeLabel")}
            </Button>
          </LabelPicker>
          <Select onValueChange={(v) => bulkDifficulty.mutate(v === NONE ? null : v)}>
            <SelectTrigger size="sm" className="w-40" aria-label={t("bulk.setDifficulty")}>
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
            <Button size="sm" className="gap-1.5" onClick={() => restoreMany.mutate()} disabled={restoreMany.isPending}>
              <ArchiveRestore className="size-4" aria-hidden />
              {t("bulk.restore")}
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setArchiveOpen(true)}>
              <Archive className="size-4" aria-hidden />
              {t("bulk.archive")}
            </Button>
          )}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
            {t("bulk.clear")}
          </Button>
        </div>
      )}

      <div className="flex items-center justify-between text-sm text-muted-foreground" aria-live="polite">
        <span>{t("resultCount", { count: total })}</span>
        {clauseCount > 0 && <span>{t("filtersActive", { count: clauseCount })}</span>}
      </div>

      {results.isError ? (
        <ErrorState title={t("loadFailed")} description={errorMessage(results.error)} onRetry={() => void results.refetch()} />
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
          action={filtered ? { label: t("clearFilters"), variant: "outline", onClick: () => replace({ f: null, q: null, sort: null }) } : undefined}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label={t("selectAll")}
                    checked={allSelected}
                    onCheckedChange={(on) => setSelected(on ? new Set(items.map((i) => i.id)) : new Set())}
                  />
                </TableHead>
                {showColumn("key") && (
                  <TableHead aria-sort={ariaSort("key")}>
                    <button type="button" className="font-medium hover:underline" onClick={() => toggleSort("key")}>
                      {t("columns.key")}
                    </button>
                  </TableHead>
                )}
                <TableHead>{t("columns.summary")}</TableHead>
                {showColumn("status") && <TableHead>{t("columns.status")}</TableHead>}
                {showColumn("labels") && <TableHead>{t("columns.labels")}</TableHead>}
                {showColumn("difficulty") && <TableHead>{t("columns.difficulty")}</TableHead>}
                {showColumn("level") && <TableHead>{t("columns.level")}</TableHead>}
                {showColumn("type") && <TableHead>{t("columns.type")}</TableHead>}
                {showColumn("used") && (
                  <TableHead aria-sort={ariaSort("used")}>
                    <button type="button" className="font-medium hover:underline" onClick={() => toggleSort("used")}>
                      {t("columns.used")}
                    </button>
                  </TableHead>
                )}
                {showColumn("updated") && (
                  <TableHead aria-sort={ariaSort("updated")}>
                    <button type="button" className="font-medium hover:underline" onClick={() => toggleSort("updated")}>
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
                  <TableRow key={item.id} data-state={selected.has(item.id) ? "selected" : undefined}>
                    <TableCell>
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
                        <Link href={`/recruiter/question-bank/${item.key}`} className="font-mono text-xs underline-offset-2 hover:underline">
                          {item.key}
                        </Link>
                      </TableCell>
                    )}
                    <TableCell className="max-w-md min-w-60">
                      <button type="button" className="line-clamp-2 text-left text-sm hover:underline" onClick={() => replace({ peek: item.key })}>
                        {item.content}
                      </button>
                    </TableCell>
                    {showColumn("status") && (
                      <TableCell>
                        <Badge className={cn("border-0", STATUS_CLASS[item.status])}>{tStatus(item.status)}</Badge>
                      </TableCell>
                    )}
                    {showColumn("labels") && (
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          {item.labels.slice(0, 3).map((l) => (
                            <LabelChip key={l.id} name={l.name} color={l.color} />
                          ))}
                          {item.labels.length > 3 && <span className="text-xs text-muted-foreground">+{item.labels.length - 3}</span>}
                          {!archived && (
                            <LabelPicker value={item.labels} onChange={(ids) => inline.mutate({ item, body: { label_ids: ids } })}>
                              <Button variant="ghost" size="icon-sm" aria-label={t("editLabels", { key: item.key })}>
                                <Tag className="size-3.5" />
                              </Button>
                            </LabelPicker>
                          )}
                        </div>
                      </TableCell>
                    )}
                    {showColumn("difficulty") && (
                      <TableCell>
                        <Select
                          value={item.difficulty ?? NONE}
                          disabled={archived}
                          onValueChange={(v) => inline.mutate({ item, body: { difficulty: v === NONE ? null : v } })}
                        >
                          <SelectTrigger size="sm" className="h-7 w-28" aria-label={t("columns.difficulty")}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>—</SelectItem>
                            {(["easy", "medium", "hard"] as const).map((d) => (
                              <SelectItem key={d} value={d}>
                                {tDiff(d)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                    )}
                    {showColumn("level") && (
                      <TableCell>
                        <Select
                          value={item.level_id ?? NONE}
                          disabled={archived}
                          onValueChange={(v) => inline.mutate({ item, body: { level_id: v === NONE ? null : v } })}
                        >
                          <SelectTrigger size="sm" className="h-7 w-28" aria-label={t("columns.level")}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>—</SelectItem>
                            {(levelOptions.data ?? []).map((l) => (
                              <SelectItem key={l.id} value={l.id}>
                                {l.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                    )}
                    {showColumn("type") && (
                      <TableCell className="text-sm">{item.question_type ? tType(item.question_type as "conceptual") : "—"}</TableCell>
                    )}
                    {showColumn("used") && <TableCell className="text-sm tabular-nums">{item.import_count}</TableCell>}
                    {showColumn("updated") && (
                      <TableCell className="text-xs whitespace-nowrap text-muted-foreground">{dateTime(item.updated_at)}</TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {results.hasNextPage && (
            <div className="border-t p-3 text-center">
              <Button variant="outline" onClick={() => void results.fetchNextPage()} disabled={results.isFetchingNextPage}>
                {t("loadMore")}
              </Button>
            </div>
          )}
        </div>
      )}

      <ArchiveDialog open={archiveOpen} onOpenChange={setArchiveOpen} items={selectedItems} onDone={() => setSelected(new Set())} />
      <QuestionPeek questionRef={peek} onClose={() => replace({ peek: null })} />
    </div>
  );
}
