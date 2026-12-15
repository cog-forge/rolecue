"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { gooeyToast } from "goey-toast";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import { ReusableBankCalibrationStrip } from "@/features/analytics/components/reusable-bank-calibration-strip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { evaluationKeys } from "@/features/recruiter/evaluation/api/evaluation";
import { invalidateQuestionBankCaches } from "@/features/recruiter/question-bank-v2/api/invalidate";
import {
  getRubricMetrics,
  listActiveRubrics,
  rubricKeys,
} from "@/features/rubrics/api/rubrics";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  deleteReusableQuestion,
  listReusableBankTags,
  listReusableBankTopics,
  listReusableQuestions,
  reusableBankKeys,
  updateReusableQuestion,
  type ReusableBankFilters,
} from "../api/reusable-bank";
import {
  reusableBankDifficulties,
  reusableBankQuestionTypes,
  reusableBankSorts,
  SENIORITY_LEVEL_OPTIONS,
  toSenioritySlug,
  type ReusableBankDifficulty,
  type ReusableBankQuestionType,
  type ReusableBankSort,
  type ReusableBankStatus,
  type ReusableQuestion,
} from "../schemas/reusable-bank-schema";
import {
  ATTENTION_BADGE_CLASS,
  QUESTION_TYPE_META,
  READY_BADGE_CLASS,
  SENIORITY_BADGE_CLASS,
  TECH_TAG_BADGE_CLASS,
  topicDotClass,
  topicPillClass,
} from "../utils/badge-styles";
import { ClassificationBadges } from "./classification-badges";
import { QuestionEditorDialog } from "./question-editor-dialog";
import { TopicPicker } from "./topic-picker";

const PAGE_SIZE = 10;
const ALL_VALUE = "__all__";

export function ReusableBankLibrary() {
  const t = useTranslations("recruiter.reusableBank");
  const tp = useTranslations("recruiter.postings");
  const tCommon = useTranslations("common");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const cache = useQueryClient();

  const [status, setStatus] = useState<ReusableBankStatus>("active");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [topicPath, setTopicPath] = useState("");
  const [levelId, setLevelId] = useState("");
  const [difficulty, setDifficulty] = useState<ReusableBankDifficulty | "">("");
  const [questionType, setQuestionType] = useState<
    ReusableBankQuestionType | ""
  >("");
  const [rubricId, setRubricId] = useState("");
  const [metricId, setMetricId] = useState("");
  const [showAllTags, setShowAllTags] = useState(false);
  const [sort, setSort] = useState<ReusableBankSort>("updated_desc");
  const [offset, setOffset] = useState(0);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ReusableQuestion | null>(null);
  const [deleting, setDeleting] = useState<ReusableQuestion | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const filters: ReusableBankFilters = useMemo(
    () => ({
      status,
      search: debouncedSearch || undefined,
      tags: selectedTags.length > 0 ? selectedTags : undefined,
      topic_path: topicPath || undefined,
      level_id: levelId || undefined,
      difficulty: difficulty || undefined,
      question_type: questionType || undefined,
      rubric_id: rubricId || undefined,
      metric_ids: metricId ? [metricId] : undefined,
      sort,
      limit: PAGE_SIZE,
      offset,
    }),
    [
      status,
      debouncedSearch,
      selectedTags,
      topicPath,
      levelId,
      difficulty,
      questionType,
      rubricId,
      metricId,
      sort,
      offset,
    ],
  );

  const listQuery = useQuery({
    queryKey: reusableBankKeys.list(user.id, filters),
    queryFn: ({ signal }) => listReusableQuestions(filters, signal),
    placeholderData: keepPreviousData,
    refetchOnMount: "always",
  });

  const tagsQuery = useQuery({
    queryKey: reusableBankKeys.tags(user.id),
    queryFn: ({ signal }) => listReusableBankTags(signal),
  });

  const topicsQuery = useQuery({
    queryKey: reusableBankKeys.topics(user.id),
    queryFn: ({ signal }) => listReusableBankTopics(signal),
    staleTime: 5 * 60_000,
  });

  const rubricsQuery = useQuery({
    queryKey: rubricKeys.active(user.id),
    queryFn: ({ signal }) => listActiveRubrics(signal),
    staleTime: 5 * 60_000,
  });

  const metricsQuery = useQuery({
    queryKey: evaluationKeys.metrics(user.id),
    queryFn: ({ signal }) => getRubricMetrics(signal),
    staleTime: 10 * 60_000,
  });

  const toggleActiveMut = useMutation({
    mutationFn: ({
      question,
      nextActive,
    }: {
      question: ReusableQuestion;
      nextActive: boolean;
    }) =>
      updateReusableQuestion(question.id, {
        expected_updated_at: question.updated_at,
        is_active: nextActive,
      }),
    onSuccess: (_, vars) => {
      if (items.length <= 1 && offset > 0) {
        setOffset(Math.max(0, offset - PAGE_SIZE));
      }
      void invalidateQuestionBankCaches(cache, user.id, "items");
      gooeyToast.success(
        vars.nextActive ? t("toast.restored") : t("toast.archived"),
      );
    },
    onError: (err) => {
      gooeyToast.error(errorMessage(err, t("toast.actionFailed")));
      void listQuery.refetch();
    },
  });

  const deleteMut = useMutation({
    mutationFn: deleteReusableQuestion,
    onSuccess: () => {
      if (items.length <= 1 && offset > 0) {
        setOffset(Math.max(0, offset - PAGE_SIZE));
      }
      void invalidateQuestionBankCaches(cache, user.id, "items");
      setDeleting(null);
      gooeyToast.success(t("toast.deleted"));
    },
    onError: (err) => {
      gooeyToast.error(errorMessage(err, t("toast.actionFailed")));
    },
  });

  const summary = listQuery.data?.summary;
  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.pagination.total ?? 0;
  const capacityPct = summary
    ? Math.min(
        100,
        Math.round((summary.active_count / summary.max_capacity) * 100),
      )
    : 0;

  const hasActiveFilters = Boolean(
    debouncedSearch ||
    selectedTags.length > 0 ||
    topicPath ||
    levelId ||
    difficulty ||
    questionType ||
    rubricId ||
    metricId,
  );

  const resetFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setSelectedTags([]);
    setTopicPath("");
    setLevelId("");
    setDifficulty("");
    setQuestionType("");
    setRubricId("");
    setMetricId("");
    setOffset(0);
  };

  const toggleTagFilter = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    );
    setOffset(0);
  };

  return (
    <section className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button
            className={pillClass}
            disabled={
              summary != null && summary.active_count >= summary.max_capacity
            }
            onClick={() => {
              setEditing(null);
              setEditorOpen(true);
            }}
          >
            <Plus className="mr-1.5 size-4" />
            {t("addQuestion")}
          </Button>
        }
      />

      <ReusableBankCalibrationStrip />

      {summary && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div
            className={`space-y-2 rounded-xl border p-4 ${
              summary.active_count > summary.max_capacity
                ? "border-rose-500/40 bg-rose-500/[0.06]"
                : "bg-card"
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("tabs.active")}
              </span>
              {summary.active_count > summary.max_capacity ? (
                <Badge
                  variant="outline"
                  className="border-rose-500/40 bg-rose-500/15 text-[10px] font-semibold text-rose-700 tabular-nums dark:text-rose-300"
                >
                  Over by {summary.active_count - summary.max_capacity}
                </Badge>
              ) : (
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  {Math.max(0, summary.max_capacity - summary.active_count)}{" "}
                  free
                </span>
              )}
            </div>
            <p className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
              {summary.active_count}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                / {summary.max_capacity}
              </span>
            </p>
            <Progress value={capacityPct} aria-label={t("capacityAria")} />
            <p className="text-xs text-muted-foreground">
              {summary.active_count > summary.max_capacity
                ? "Over your Question Bank quota. Archive or delete questions before adding new ones."
                : t("capacityHint")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setStatus("active");
              setOffset(0);
            }}
            className="space-y-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/6 p-4 text-left transition-colors hover:border-emerald-500/45"
          >
            <span className="text-xs font-medium tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
              {t("badges.ready")}
            </span>
            <p className="text-2xl font-bold tracking-tight text-emerald-700 tabular-nums dark:text-emerald-300">
              {Math.max(
                0,
                summary.active_count - summary.needs_attention_count,
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("capacityLabel", {
                active: summary.active_count,
                max: summary.max_capacity,
              })}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatus(
                summary.needs_attention_count > 0
                  ? "needs_attention"
                  : "archived",
              );
              setOffset(0);
            }}
            className={`space-y-1.5 rounded-xl border p-4 text-left transition-colors ${
              summary.needs_attention_count > 0
                ? "border-amber-500/35 bg-amber-500/8 hover:border-amber-500/60"
                : "bg-card hover:border-foreground/25"
            }`}
          >
            <span
              className={`text-xs font-medium tracking-wide uppercase ${
                summary.needs_attention_count > 0
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-muted-foreground"
              }`}
            >
              {t("tabs.needsAttention")}
            </span>
            <p
              className={`text-2xl font-bold tracking-tight tabular-nums ${
                summary.needs_attention_count > 0
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-foreground"
              }`}
            >
              {summary.needs_attention_count}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("tabs.archived")}: {summary.archived_count}
            </p>
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={status}
          onValueChange={(v) => {
            setStatus(v as ReusableBankStatus);
            setOffset(0);
          }}
        >
          <TabsList>
            <TabsTrigger value="active">
              {t("tabs.active")}
              {summary != null && (
                <Badge variant="secondary" className="ml-1.5 tabular-nums">
                  {summary.active_count}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="needs_attention">
              {t("tabs.needsAttention")}
              {summary != null && summary.needs_attention_count > 0 && (
                <Badge variant="destructive" className="ml-1.5 tabular-nums">
                  {summary.needs_attention_count}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="archived">
              {t("tabs.archived")}
              {summary != null && (
                <Badge variant="outline" className="ml-1.5 tabular-nums">
                  {summary.archived_count}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Select
          value={sort}
          onValueChange={(v) => {
            setSort(v as ReusableBankSort);
            setOffset(0);
          }}
        >
          <SelectTrigger className="w-48" aria-label={t("sortLabel")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {reusableBankSorts.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`sort.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-3 rounded-xl border bg-card p-4">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={searchInput}
              placeholder={t("filters.searchPlaceholder")}
              className="pl-9"
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <Select
            value={levelId || ALL_VALUE}
            onValueChange={(v) => {
              setLevelId(v === ALL_VALUE ? "" : v);
              setOffset(0);
            }}
          >
            <SelectTrigger aria-label={t("filters.seniority")}>
              <SelectValue placeholder={t("filters.seniority")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>
                {t("filters.allSeniority")}
              </SelectItem>
              {SENIORITY_LEVEL_OPTIONS.map((lvl) => (
                <SelectItem key={lvl.id} value={lvl.id}>
                  {tp(`level.${lvl.slug}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={difficulty || ALL_VALUE}
            onValueChange={(v) => {
              setDifficulty(
                v === ALL_VALUE ? "" : (v as ReusableBankDifficulty),
              );
              setOffset(0);
            }}
          >
            <SelectTrigger aria-label={t("filters.difficulty")}>
              <SelectValue placeholder={t("filters.difficulty")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>
                {t("filters.allDifficulty")}
              </SelectItem>
              {reusableBankDifficulties.map((d) => (
                <SelectItem key={d} value={d}>
                  {t(`editor.difficulty.${d}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={metricId || ALL_VALUE}
            onValueChange={(v) => {
              setMetricId(v === ALL_VALUE ? "" : v);
              setOffset(0);
            }}
          >
            <SelectTrigger aria-label={t("filters.evaluationArea")}>
              <SelectValue placeholder={t("filters.evaluationArea")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>
                {t("filters.allEvaluationAreas")}
              </SelectItem>
              {(metricsQuery.data ?? []).map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <TopicPicker
            topics={topicsQuery.data ?? []}
            mode="path"
            value={topicPath || null}
            onChange={(next) => {
              setTopicPath(next ?? "");
              setOffset(0);
            }}
            placeholder={t("filters.allTopics")}
            allowDomainSelection
            showCounts
            className="w-64"
          />

          <Select
            value={questionType || ALL_VALUE}
            onValueChange={(v) => {
              setQuestionType(
                v === ALL_VALUE ? "" : (v as ReusableBankQuestionType),
              );
              setOffset(0);
            }}
          >
            <SelectTrigger className="w-48" aria-label="Question type">
              <SelectValue placeholder="All question types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All question types</SelectItem>
              {reusableBankQuestionTypes.map((qt) => (
                <SelectItem key={qt} value={qt}>
                  {QUESTION_TYPE_META[qt].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={rubricId || ALL_VALUE}
            onValueChange={(v) => {
              setRubricId(v === ALL_VALUE ? "" : v);
              setOffset(0);
            }}
          >
            <SelectTrigger
              className="w-60"
              aria-label={t("filters.scoringGuide")}
            >
              <SelectValue placeholder={t("filters.scoringGuide")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>
                {t("filters.allScoringGuides")}
              </SelectItem>
              {(rubricsQuery.data ?? []).map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {(
            (showAllTags ? tagsQuery.data : tagsQuery.data?.slice(0, 14)) ?? []
          ).map((tag) => {
            const active = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTagFilter(tag)}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted"
                }`}
              >
                #{tag}
              </button>
            );
          })}

          {(tagsQuery.data?.length ?? 0) > 14 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setShowAllTags((v) => !v)}
            >
              {showAllTags
                ? t("filters.showLessTags")
                : t("filters.showAllTags", {
                    count: tagsQuery.data?.length ?? 0,
                  })}
            </Button>
          )}

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={resetFilters}
            >
              {t("filters.clear")}
            </Button>
          )}
        </div>
      </div>

      {listQuery.isPending && (
        <div role="status" className="space-y-3">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      )}

      {listQuery.isError && (
        <ErrorState
          title={t("error.title")}
          description={errorMessage(
            listQuery.error,
            tCommon("messages.tryAgainLater"),
          )}
        >
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => void listQuery.refetch()}
          >
            {tCommon("actions.tryAgain")}
          </Button>
        </ErrorState>
      )}

      {!listQuery.isPending && !listQuery.isError && items.length === 0 && (
        <EmptyState
          title={
            hasActiveFilters
              ? t("empty.filteredTitle")
              : status === "needs_attention"
                ? t("empty.needsAttentionTitle")
                : status === "archived"
                  ? t("empty.archivedTitle")
                  : t("empty.title")
          }
          description={
            hasActiveFilters
              ? t("empty.filteredDescription")
              : status === "needs_attention"
                ? t("empty.needsAttentionDescription")
                : status === "archived"
                  ? t("empty.archivedDescription")
                  : t("empty.description")
          }
        >
          {offset > 0 && total > 0 ? (
            <Button
              variant="outline"
              onClick={() =>
                setOffset(
                  Math.max(0, Math.floor((total - 1) / PAGE_SIZE) * PAGE_SIZE),
                )
              }
            >
              {t("previous")}
            </Button>
          ) : hasActiveFilters ? (
            <Button variant="outline" onClick={resetFilters}>
              {t("filters.clear")}
            </Button>
          ) : status === "active" ? (
            <Button
              className={pillClass}
              onClick={() => {
                setEditing(null);
                setEditorOpen(true);
              }}
            >
              <Plus className="mr-1.5 size-4" />
              {t("addQuestion")}
            </Button>
          ) : null}
        </EmptyState>
      )}

      {!listQuery.isPending && !listQuery.isError && items.length > 0 && (
        <div className="space-y-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="space-y-3 rounded-xl border bg-card p-5 transition-colors hover:border-foreground/20"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.topic_path && (
                      <Badge
                        variant="outline"
                        className={`gap-1.5 rounded-full text-xs font-medium ${topicPillClass(item.topic_path)}`}
                      >
                        <span
                          aria-hidden
                          className={`size-1.5 shrink-0 rounded-full ${topicDotClass(item.topic_path)}`}
                        />
                        {item.topic_path
                          .split("/")
                          .filter(Boolean)
                          .map((seg) =>
                            seg
                              .split("-")
                              .map(
                                (w) => w.charAt(0).toUpperCase() + w.slice(1),
                              )
                              .join(" "),
                          )
                          .join(" › ")}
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
                          className={SENIORITY_BADGE_CLASS}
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
                    {item.ready_for_import ? (
                      <Badge
                        variant="outline"
                        className={`gap-1 ${READY_BADGE_CLASS}`}
                      >
                        <CheckCircle2 className="size-3" />
                        {t("badges.ready")}
                      </Badge>
                    ) : (
                      <>
                        {item.rubric_needs_update && (
                          <Badge variant="destructive" className="gap-1">
                            <AlertCircle className="size-3" />
                            {t("badges.updateScoringGuide")}
                          </Badge>
                        )}
                        {item.answer_missing && (
                          <Badge
                            variant="outline"
                            className={`gap-1 ${ATTENTION_BADGE_CLASS}`}
                          >
                            <AlertCircle className="size-3" />
                            {t("badges.addReferenceAnswer")}
                          </Badge>
                        )}
                      </>
                    )}
                  </div>

                  <p className="text-base leading-relaxed font-semibold text-foreground [overflow-wrap:anywhere]">
                    {item.content}
                  </p>

                  {item.expected_answer && (
                    <div className="rounded-lg border-l-2 border-rolecue-brand/45 bg-muted/35 px-3.5 py-2">
                      <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {t("referenceAnswerPrefix")}:{" "}
                        </span>
                        {item.expected_answer}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5 text-xs text-muted-foreground">
                    <span className="font-medium tabular-nums">
                      {t("usedCount", { count: item.import_count })}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {item.is_active ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditing(item);
                          setEditorOpen(true);
                        }}
                      >
                        <Pencil className="mr-1.5 size-3.5" />
                        {t("actions.edit")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={toggleActiveMut.isPending}
                        onClick={() =>
                          toggleActiveMut.mutate({
                            question: item,
                            nextActive: false,
                          })
                        }
                      >
                        <Archive className="mr-1.5 size-3.5" />
                        {t("actions.archive")}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={
                          toggleActiveMut.isPending ||
                          (summary != null &&
                            summary.active_count >= summary.max_capacity)
                        }
                        title={
                          summary != null &&
                          summary.active_count >= summary.max_capacity
                            ? `Question Bank is at capacity (${summary.active_count}/${summary.max_capacity}).`
                            : undefined
                        }
                        onClick={() =>
                          toggleActiveMut.mutate({
                            question: item,
                            nextActive: true,
                          })
                        }
                      >
                        <ArchiveRestore className="mr-1.5 size-3.5" />
                        {t("actions.restore")}
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={deleteMut.isPending}
                        onClick={() => setDeleting(item)}
                      >
                        <Trash2 className="mr-1.5 size-3.5" />
                        {t("actions.delete")}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}

          {total > PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3">
              <p className="text-xs text-muted-foreground tabular-nums">
                {t("pagination", {
                  from: offset + 1,
                  to: Math.min(offset + PAGE_SIZE, total),
                  total,
                })}
                {" · "}
                <strong className="font-medium text-foreground">
                  {t("pageOf", {
                    page: Math.floor(offset / PAGE_SIZE) + 1,
                    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
                  })}
                </strong>
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                >
                  {t("previous")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={offset + PAGE_SIZE >= total}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                >
                  {t("next")}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <QuestionEditorDialog
        open={editorOpen}
        userId={user.id}
        question={editing}
        rubrics={rubricsQuery.data ?? []}
        knownTags={tagsQuery.data ?? []}
        onClose={() => setEditorOpen(false)}
      />

      <Dialog
        open={deleting != null}
        onOpenChange={(isOpen) =>
          !isOpen && !deleteMut.isPending && setDeleting(null)
        }
      >
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("deleteDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("deleteDialog.description")}
            </DialogDescription>
          </DialogHeader>
          {deleting && (
            <p className="rounded-lg border bg-muted/30 p-3 text-sm">
              {deleting.content}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={deleteMut.isPending}
              onClick={() => setDeleting(null)}
            >
              {t("editor.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMut.isPending}
              onClick={() => deleting && deleteMut.mutate(deleting.id)}
            >
              {t("deleteDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
