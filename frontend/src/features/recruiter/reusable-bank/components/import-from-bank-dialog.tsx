"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { gooeyToast } from "goey-toast";
import { Check, Filter, LoaderCircle, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { invalidateQuestionBankCaches } from "@/features/recruiter/question-bank-v2/api/invalidate";
import { ImportFilter } from "@/features/recruiter/question-bank-v2/components/import-filter";
import type { FilterNode } from "@/features/recruiter/question-bank-v2/api/types";
import { jobPostingKeys } from "@/features/recruiter/job-postings/api/job-postings";
import {
  importFromBank,
  questionBankKeys,
} from "@/features/recruiter/question-bank/api/question-bank";
import type {
  BankQuestion,
  ImportFromBankResult,
} from "@/features/recruiter/question-bank/schemas/question-bank-schema";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  listReusableQuestions,
  reusableBankKeys,
  type ReusableBankFilters,
} from "../api/reusable-bank";
import {
  SENIORITY_LEVEL_OPTIONS,
  toSenioritySlug,
} from "../schemas/reusable-bank-schema";
import { ClassificationBadges } from "./classification-badges";
import {
  SENIORITY_BADGE_CLASS,
  TECH_TAG_BADGE_CLASS,
} from "../utils/badge-styles";

const ALL_VALUE = "__all__";
const MAX_IMPORT_BATCH = 50;

// Mirrors backend questiontext.Canonicalize for UI "Already in this posting" badge matching.
function canonicalText(raw: string): string {
  let s = raw.toLowerCase().trim().replace(/\s+/g, " ");
  for (;;) {
    const prev = s;
    while (
      s.length >= 2 &&
      ((s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith("'") && s.endsWith("'")))
    ) {
      s = s.slice(1, -1).trim();
    }
    s = s.replace(/[?.!:;\s]+$/, "").trim();
    if (s === prev) break;
  }
  return s;
}

type ImportFromBankDialogProps = {
  open: boolean;
  userId: string;
  postingId: string;
  postingLevelId: string | null;
  existingQuestions: BankQuestion[];
  missingMetricIds: string[];
  maxBankSize: number;
  onImported: (result: ImportFromBankResult) => void;
  onClose: () => void;
};

export function ImportFromBankDialog(props: ImportFromBankDialogProps) {
  if (!props.open) return null;
  return (
    <ImportFromBankDialogInner
      key={props.postingId}
      userId={props.userId}
      postingId={props.postingId}
      postingLevelId={props.postingLevelId}
      existingQuestions={props.existingQuestions}
      missingMetricIds={props.missingMetricIds}
      maxBankSize={props.maxBankSize}
      onImported={props.onImported}
      onClose={props.onClose}
    />
  );
}

function ImportFromBankDialogInner({
  userId,
  postingId,
  existingQuestions,
  missingMetricIds,
  maxBankSize,
  onImported,
  onClose,
}: Omit<ImportFromBankDialogProps, "open">) {
  const t = useTranslations("recruiter.reusableBank.importModal");
  const tq = useTranslations("qbank.import");
  const tp = useTranslations("recruiter.postings");
  const errorMessage = useApiErrorMessage();
  const cache = useQueryClient();

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterMissingMetrics, setFilterMissingMetrics] = useState(false);
  const [panelFilter, setPanelFilter] = useState<FilterNode>({});
  const [matchingIds, setMatchingIds] = useState<Set<string> | null>(null);
  const [filterTruncated, setFilterTruncated] = useState<{
    loaded: number;
    total: number;
  } | null>(null);
  const [offset, setOffset] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const PAGE_SIZE = 10;
  const FETCH_LIMIT = 100;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const baseFilters: Omit<ReusableBankFilters, "offset"> = useMemo(
    () => ({
      status: "active",
      ready_only: true,
      search: debouncedSearch || undefined,
      metric_ids:
        filterMissingMetrics && missingMetricIds.length > 0
          ? missingMetricIds
          : undefined,
      limit: FETCH_LIMIT,
    }),
    [debouncedSearch, filterMissingMetrics, missingMetricIds],
  );

  const bankQuery = useInfiniteQuery({
    queryKey: [
      ...reusableBankKeys.all(userId),
      "import-pages",
      baseFilters,
    ] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      listReusableQuestions({ ...baseFilters, offset: pageParam }, signal),
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.pagination.offset + lastPage.items.length;
      return nextOffset < lastPage.pagination.total ? nextOffset : undefined;
    },
    placeholderData: keepPreviousData,
  });

  const allLoadedItems = useMemo(() => {
    const seen = new Set<string>();
    const combined = [];
    for (const page of bankQuery.data?.pages ?? []) {
      for (const item of page.items) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          combined.push(item);
        }
      }
    }
    return combined;
  }, [bankQuery.data?.pages]);

  const serverTotal = bankQuery.data?.pages[0]?.pagination.total ?? 0;
  const isTruncated =
    Boolean(bankQuery.hasNextPage) && allLoadedItems.length < serverTotal;

  const existingSourceIds = useMemo(
    () =>
      new Set(
        existingQuestions
          .map((q) => q.source_bank_question_id)
          .filter((id): id is string => Boolean(id)),
      ),
    [existingQuestions],
  );

  const existingCanonicalSet = useMemo(
    () => new Set(existingQuestions.map((q) => canonicalText(q.content))),
    [existingQuestions],
  );

  const remainingSlots = Math.max(0, maxBankSize - existingQuestions.length);
  const maxSelectable = Math.min(MAX_IMPORT_BATCH, remainingSlots);

  const importMut = useMutation({
    mutationFn: (ids: string[]) => importFromBank(postingId, ids),
    onSuccess: (res) => {
      void cache.invalidateQueries({
        queryKey: questionBankKeys.detail(userId, postingId),
      });
      void cache.invalidateQueries({
        queryKey: jobPostingKeys.detail(userId, postingId),
      });
      void cache.invalidateQueries({ queryKey: jobPostingKeys.lists(userId) });
      void invalidateQuestionBankCaches(cache, userId, "items");
      onImported(res);
      const totalSkipped =
        res.skipped_already_in_posting + res.skipped_not_ready;
      if (totalSkipped > 0) {
        gooeyToast.success(
          t("importedWithSkippedToast", {
            count: res.imported,
            skipped: totalSkipped,
          }),
        );
      } else {
        gooeyToast.success(t("importedToast", { count: res.imported }));
      }
      onClose();
    },
    onError: (err) => {
      gooeyToast.error(errorMessage(err, t("importError")));
    },
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= maxSelectable) return prev;
      return [...prev, id];
    });
  };

  const sortedItems = useMemo(() => {
    const rawItems = allLoadedItems.filter(
      (i) => !matchingIds || matchingIds.has(i.id),
    );
    const isExisting = (item: (typeof rawItems)[number]) =>
      existingSourceIds.has(item.id) ||
      existingCanonicalSet.has(canonicalText(item.content));
    const available: typeof rawItems = [];
    const existing: typeof rawItems = [];
    for (const item of rawItems) {
      if (isExisting(item)) existing.push(item);
      else available.push(item);
    }
    return [...available, ...existing];
  }, [allLoadedItems, existingSourceIds, existingCanonicalSet, matchingIds]);

  const total = sortedItems.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safeOffset = offset >= total && total > 0 ? 0 : offset;
  const currentPage = Math.floor(safeOffset / PAGE_SIZE) + 1;
  const items = useMemo(
    () => sortedItems.slice(safeOffset, safeOffset + PAGE_SIZE),
    [sortedItems, safeOffset],
  );

  const selectableOnPage = useMemo(
    () =>
      items.filter(
        (item) =>
          !existingSourceIds.has(item.id) &&
          !existingCanonicalSet.has(canonicalText(item.content)),
      ),
    [items, existingSourceIds, existingCanonicalSet],
  );
  const selectedOnPageCount = useMemo(
    () =>
      selectableOnPage.filter((item) => selectedIds.includes(item.id)).length,
    [selectableOnPage, selectedIds],
  );
  const allSelectablePageSelected =
    selectableOnPage.length > 0 &&
    selectedOnPageCount === selectableOnPage.length;
  const someSelectablePageSelected =
    selectedOnPageCount > 0 && !allSelectablePageSelected;
  const toggleSelectAllPage = () => {
    if (allSelectablePageSelected) {
      const pageSet = new Set(selectableOnPage.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
      return;
    }
    setSelectedIds((prev) => {
      const next = [...prev];
      for (const item of selectableOnPage) {
        if (next.length >= maxSelectable) break;
        if (!next.includes(item.id)) next.push(item.id);
      }
      return next;
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(isOpen) => !isOpen && !importMut.isPending && onClose()}
    >
      <DialogContent className="flex h-[min(46rem,90dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="border-b px-5 py-3">
          <DialogTitle className="text-base font-semibold">
            {t("title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("description", {
              remaining: remainingSlots,
              max: maxSelectable,
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 border-b bg-muted/20 px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <label
                    className={`inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md select-none ${
                      selectableOnPage.length === 0 ||
                      (!allSelectablePageSelected &&
                        selectedIds.length >= maxSelectable)
                        ? "cursor-not-allowed opacity-50"
                        : "hover:bg-muted/40"
                    }`}
                  >
                    <Checkbox
                      aria-label={
                        allSelectablePageSelected
                          ? t("deselectPage")
                          : t("selectAllPage")
                      }
                      checked={
                        allSelectablePageSelected
                          ? true
                          : someSelectablePageSelected
                            ? "indeterminate"
                            : false
                      }
                      disabled={
                        selectableOnPage.length === 0 ||
                        (!allSelectablePageSelected &&
                          selectedIds.length >= maxSelectable)
                      }
                      onCheckedChange={toggleSelectAllPage}
                    />
                  </label>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {allSelectablePageSelected
                    ? t("deselectPage")
                    : t("selectAllPage")}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            <div className="relative min-w-48 flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={search}
                placeholder={t("searchPlaceholder")}
                className="h-9 bg-background pl-9 text-sm"
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <ImportFilter
              filter={panelFilter}
              onFilterChange={(f) => {
                setPanelFilter(f);
                setOffset(0);
              }}
              onMatchingIds={setMatchingIds}
              matchingCount={sortedItems.length}
              onFilterTruncated={setFilterTruncated}
            />
          </div>

          {missingMetricIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5">
              <span className="text-xs font-medium text-amber-800 dark:text-amber-200">
                {t("missingCoverageHint", { count: missingMetricIds.length })}
              </span>
              <Button
                type="button"
                size="sm"
                variant={filterMissingMetrics ? "default" : "outline"}
                className="h-7 text-xs"
                onClick={() => {
                  setFilterMissingMetrics((prev) => !prev);
                  setOffset(0);
                }}
              >
                <Filter className="mr-1.5 size-3" />
                {t("filterMissingAreas")}
              </Button>
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {bankQuery.isPending && (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              {t("loading")}
            </div>
          )}

          {bankQuery.isError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive"
            >
              <span>{errorMessage(bankQuery.error, t("loadError"))}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void bankQuery.refetch()}
              >
                {t("retry")}
              </Button>
            </div>
          )}

          {!bankQuery.isPending && !bankQuery.isError && isTruncated && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
            >
              <span className="tabular-nums">
                {tq("truncatedNotice", {
                  loaded: allLoadedItems.length,
                  total: serverTotal,
                })}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 cursor-pointer gap-1.5 text-xs"
                disabled={bankQuery.isFetchingNextPage}
                onClick={() => void bankQuery.fetchNextPage()}
              >
                {bankQuery.isFetchingNextPage && (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                )}
                {bankQuery.isFetchingNextPage
                  ? tq("loadingMore")
                  : tq("loadMore")}
              </Button>
            </div>
          )}

          {!bankQuery.isPending && !bankQuery.isError && filterTruncated && (
            <p
              role="status"
              className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-1.5 text-xs text-amber-900 tabular-nums dark:text-amber-200"
            >
              {tq("filterTruncatedNotice", {
                loaded: filterTruncated.loaded,
                total: filterTruncated.total,
              })}
            </p>
          )}

          {!bankQuery.isPending && !bankQuery.isError && items.length === 0 && (
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
              {t("empty")}
            </div>
          )}

          {!bankQuery.isPending && !bankQuery.isError && items.length > 0 && (
            <div className="space-y-2">
              {items.map((item) => {
                const alreadyInPosting =
                  existingSourceIds.has(item.id) ||
                  existingCanonicalSet.has(canonicalText(item.content));
                const checked = selectedIds.includes(item.id);
                const disabled =
                  alreadyInPosting ||
                  (!checked && selectedIds.length >= maxSelectable);

                return (
                  <label
                    key={item.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-all ${
                      alreadyInPosting
                        ? "cursor-not-allowed bg-muted/30 opacity-55"
                        : checked
                          ? "border-rolecue-brand bg-rolecue-brand/6 ring-1 ring-rolecue-brand/25"
                          : "bg-card hover:border-foreground/25 hover:bg-muted/25"
                    }`}
                  >
                    <Checkbox
                      checked={checked}
                      disabled={disabled}
                      onCheckedChange={() => !disabled && toggleSelect(item.id)}
                      className="mt-1 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {alreadyInPosting && (
                          <Badge variant="secondary" className="gap-1 text-xs">
                            <Check className="size-3" />
                            {t("alreadyInPosting")}
                          </Badge>
                        )}
                        {item.tags.map((tag) => (
                          <Badge
                            key={tag}
                            variant="outline"
                            className={`text-xs ${TECH_TAG_BADGE_CLASS}`}
                          >
                            #{tag}
                          </Badge>
                        ))}
                        {(() => {
                          const slug = toSenioritySlug(item.level_name);
                          return slug ? (
                            <Badge
                              variant="outline"
                              className={`text-xs ${SENIORITY_BADGE_CLASS}`}
                            >
                              {tp(`level.${slug}`)}
                            </Badge>
                          ) : item.level_name ? (
                            <Badge
                              variant="outline"
                              className={`text-xs ${SENIORITY_BADGE_CLASS}`}
                            >
                              {item.level_name}
                            </Badge>
                          ) : null;
                        })()}
                        <ClassificationBadges
                          questionType={item.question_type}
                          difficulty={item.difficulty}
                        />
                      </div>
                      <p className="text-sm leading-snug font-semibold text-foreground [overflow-wrap:anywhere]">
                        {item.content}
                      </p>
                      {item.expected_answer && (
                        <p className="line-clamp-2 border-l-2 border-rolecue-brand/35 pl-2.5 text-xs leading-relaxed text-muted-foreground">
                          {item.expected_answer}
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-2 border-t bg-muted/30 px-5 py-2.5">
          {!bankQuery.isPending && !bankQuery.isError && total > PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
              <span className="text-xs text-muted-foreground tabular-nums">
                {t("pagination", {
                  from: safeOffset + 1,
                  to: Math.min(safeOffset + PAGE_SIZE, total),
                  total,
                })}
                {" · "}
                <strong className="font-medium text-foreground">
                  {t("pageOf", { page: currentPage, pages: totalPages })}
                </strong>
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  disabled={safeOffset === 0}
                  onClick={() => setOffset(Math.max(0, safeOffset - PAGE_SIZE))}
                >
                  {t("previous")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  disabled={safeOffset + PAGE_SIZE >= total}
                  onClick={() => setOffset(safeOffset + PAGE_SIZE)}
                >
                  {t("next")}
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-foreground tabular-nums sm:text-sm">
              {t("selectedCount", {
                selected: selectedIds.length,
                max: maxSelectable,
              })}
            </span>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={importMut.isPending}
                onClick={onClose}
              >
                {t("cancel")}
              </Button>
              <Button
                size="sm"
                disabled={selectedIds.length === 0 || importMut.isPending}
                onClick={() => importMut.mutate(selectedIds)}
              >
                {importMut.isPending
                  ? t("importing")
                  : t("importAction", { count: selectedIds.length })}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
