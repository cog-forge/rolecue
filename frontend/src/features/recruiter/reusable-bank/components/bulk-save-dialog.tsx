"use client";

import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "@/components/ui/goey-toaster";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  LoaderCircle,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useBankOptions } from "@/features/recruiter/question-bank-v2/hooks/use-bank-options";
import { chipStyle } from "@/features/recruiter/question-bank-v2/utils/colors";
import { READY_BADGE_CLASS, TECH_TAG_BADGE_CLASS } from "../utils/badge-styles";
import { TopicPicker } from "./topic-picker";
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
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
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
import { questionBankKeys } from "@/features/recruiter/question-bank/api/question-bank";
import { invalidateQuestionBankCaches } from "@/features/recruiter/question-bank-v2/api/invalidate";
import { cn } from "@/lib/utils";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  classifyBulkSave,
  confirmBulkSave,
  listReusableBankTags,
  previewBulkSave,
  reusableBankKeys,
  type BulkSaveConfirmItemBody,
} from "../api/reusable-bank";
import {
  MAX_TAG_RUNES,
  MAX_TAGS,
  runeLength,
  type BulkSaveConfirmResult,
  type BulkSavePreviewItem,
  type ReusableBankDifficulty,
  type ReusableBankQuestionType,
} from "../schemas/reusable-bank-schema";
import { CustomFieldEditor } from "@/features/recruiter/question-bank-v2/components/question-detail";
import {
  listCustomFields,
  qbankKeys,
} from "@/features/recruiter/question-bank-v2/api/qbank2";
import { useBankPrefs } from "@/features/recruiter/question-bank-v2/hooks/use-bank-options";
import { missingRequired } from "@/features/recruiter/question-bank-v2/utils/options";

type DecisionAction = "save_new" | "skip" | "replace_old" | "merge_tags";
type ReviewFilter = "all" | "needs_decision" | "new";

const NONE_VALUE = "__none__";

const CANONICAL_TAG_SUGGESTIONS = [
  "accessibility",
  "algorithms",
  "api",
  "architecture",
  "auth",
  "aws",
  "backend",
  "behavioral",
  "caching",
  "ci-cd",
  "cloud",
  "concurrency",
  "css",
  "database",
  "debugging",
  "deployment",
  "devops",
  "distributed-systems",
  "docker",
  "frontend",
  "gin",
  "go",
  "graphql",
  "grpc",
  "indexing",
  "java",
  "javascript",
  "jwt",
  "kafka",
  "kubernetes",
  "leadership",
  "llm",
  "microservices",
  "mongodb",
  "nextjs",
  "nodejs",
  "oauth",
  "observability",
  "performance",
  "postgresql",
  "python",
  "qa",
  "react",
  "redis",
  "reliability",
  "rest",
  "security",
  "spring-boot",
  "sql",
  "system-design",
  "testing",
  "transactions",
  "typescript",
  "ui",
] as const;

function defaultAction(item: BulkSavePreviewItem): DecisionAction {
  // Anything that looks like a question already there is not saved again unless the recruiter says so.
  if (
    item.status === "exact_duplicate" ||
    item.status === "semantic_duplicate" ||
    item.status === "similar"
  )
    return "skip";
  return "save_new";
}

type BulkSaveDialogProps = {
  open: boolean;
  userId: string;
  postingId: string;
  coreQuestionIds: string[];
  onClose: () => void;
};

// How many question rows are mounted first, and how many are added per step after that.
const FIRST_ROWS = 4;
const ROW_BATCH = 4;

export function BulkSaveToBankDialog(props: BulkSaveDialogProps) {
  if (!props.open || props.coreQuestionIds.length === 0) return null;
  return (
    <BulkSaveToBankDialogInner
      key={`${props.postingId}:${props.coreQuestionIds.join(",")}`}
      userId={props.userId}
      postingId={props.postingId}
      coreQuestionIds={props.coreQuestionIds}
      onClose={props.onClose}
    />
  );
}

function BulkSaveToBankDialogInner({
  userId,
  postingId,
  coreQuestionIds,
  onClose,
}: Omit<BulkSaveDialogProps, "open">) {
  const t = useTranslations("recruiter.reusableBank.bulkSave");
  const tq = useTranslations("qbank.bulkSave");
  const tc = useTranslations("qbank.create");
  // The fields a question written by hand must have are required here too.
  const required = useBankPrefs().prefs.required;
  const fieldDefs = useQuery({
    queryKey: qbankKeys.customFields(userId),
    queryFn: () => listCustomFields(),
    staleTime: 5 * 60_000,
  });
  const requiredCustom = (fieldDefs.data ?? []).filter(
    (d) => d.required && !d.archived_at,
  );
  const [custom, setCustom] = useState<Record<string, unknown>>({});
  const bank = useBankOptions();
  const errorMessage = useApiErrorMessage();
  const cache = useQueryClient();

  const [actionOverrides, setActionOverrides] = useState<
    Record<string, DecisionAction>
  >({});
  const [removedIds, setRemovedIds] = useState<Record<string, boolean>>({});
  const [removedOrder, setRemovedOrder] = useState<string[]>([]);
  const [topicOverrides, setTopicOverrides] = useState<
    Record<string, string | null>
  >({});
  const [typeOverrides, setTypeOverrides] = useState<
    Record<string, ReusableBankQuestionType | null>
  >({});
  const [difficultyOverrides, setDifficultyOverrides] = useState<
    Record<string, ReusableBankDifficulty | null>
  >({});
  const [tagOverrides, setTagOverrides] = useState<Record<string, string[]>>(
    {},
  );
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [focusedTagInputId, setFocusedTagInputId] = useState<string | null>(
    null,
  );
  const [filterTab, setFilterTab] = useState<ReviewFilter>("all");
  const [confirmPromptMode, setConfirmPromptMode] = useState<
    null | "partial" | "none_classified" | "capacity_exceeded"
  >(null);
  const [confirmResult, setConfirmResult] =
    useState<BulkSaveConfirmResult | null>(null);

  const previewQuery = useQuery({
    queryKey: [
      ...reusableBankKeys.all(userId),
      "bulk-preview",
      postingId,
      coreQuestionIds,
    ],
    // Step 1: exact + lexical duplicate check. Returns in tens of milliseconds, so the dialog opens at once.
    queryFn: ({ signal }) =>
      previewBulkSave(
        {
          posting_id: postingId,
          core_question_ids: coreQuestionIds,
          skip_semantic: true,
        },
        signal,
      ),
    // Closing and reopening the dialog reuses the last result instead of recalculating. Any change to the bank
    // (which invalidates reusableBankKeys.all) or a confirmed save drops it.
    staleTime: 2 * 60_000,
    gcTime: 10 * 60_000,
    retry: false,
  });
  // Step 2: the AI "same meaning" check runs in the background and upgrades the rows when it arrives.
  const semanticQuery = useQuery({
    queryKey: [
      ...reusableBankKeys.all(userId),
      "bulk-preview-semantic",
      postingId,
      coreQuestionIds,
    ],
    queryFn: ({ signal }) =>
      previewBulkSave(
        { posting_id: postingId, core_question_ids: coreQuestionIds },
        signal,
      ),
    enabled: previewQuery.isSuccess,
    staleTime: 2 * 60_000,
    gcTime: 10 * 60_000,
    retry: false,
  });
  const checkingMeaning =
    previewQuery.isSuccess &&
    (semanticQuery.isPending || semanticQuery.isFetching);
  const semanticFailed =
    previewQuery.isSuccess &&
    semanticQuery.isError &&
    !semanticQuery.isFetching;
  // The questions are listed as soon as the quick check (exact and lexical) is back, which is tens of
  // milliseconds. The same-meaning check is an AI call that takes seconds, so waiting for it kept the dialog empty;
  // it now upgrades the rows when it arrives, and "Confirm save" waits for it. If it fails, the quick result stands.
  const preview = semanticQuery.data ?? previewQuery.data ?? null;

  const bankTagsQuery = useQuery({
    queryKey: reusableBankKeys.tags(userId),
    queryFn: ({ signal }) => listReusableBankTags(signal),
    staleTime: 60_000,
  });
  const ownBankTags = bankTagsQuery.data ?? [];
  const ownBankTagSet = new Set(ownBankTags);
  const tagPool = Array.from(
    new Set([
      ...ownBankTags,
      ...Object.values(tagOverrides).flat(),
      ...CANONICAL_TAG_SUGGESTIONS,
    ]),
  );

  // One key per confirm attempt: a double click or a retry returns the first result instead of saving twice.
  const idempotencyKeyRef = useRef<string | null>(null);
  const confirmMut = useMutation({
    mutationFn: (body: Parameters<typeof confirmBulkSave>[0]) => {
      idempotencyKeyRef.current ??= crypto.randomUUID();
      return confirmBulkSave(body, idempotencyKeyRef.current);
    },
    onSettled: () => {
      idempotencyKeyRef.current = null;
    },
    onSuccess: async (res) => {
      setConfirmPromptMode(null);
      cache.removeQueries({
        queryKey: [...reusableBankKeys.all(userId), "bulk-preview"],
      });
      cache.removeQueries({
        queryKey: [...reusableBankKeys.all(userId), "bulk-preview-semantic"],
      });
      cache.removeQueries({
        queryKey: [...reusableBankKeys.all(userId), "bulk-classify"],
      });
      await Promise.all([
        invalidateQuestionBankCaches(cache, userId, "items"),
        cache.invalidateQueries({
          queryKey: questionBankKeys.detail(userId, postingId),
        }),
      ]);
      const hasCapacitySkip = res.outcomes.some(
        (o) => o.status === "skipped_capacity_limit",
      );
      if (res.failed_count > 0 || hasCapacitySkip) {
        setConfirmResult(res);
        gooeyToast.warning(
          t("outcomeSummaryWarning", {
            saved: res.saved_count,
            replaced: res.replaced_count,
            skipped: res.skipped_count,
            failed: res.failed_count,
          }),
        );
        return;
      }
      gooeyToast.success(
        t("savedToast", {
          saved: res.saved_count,
          replaced: res.replaced_count,
          skipped: res.skipped_count,
        }),
      );
      onClose();
    },
    onError: (err) => {
      setConfirmPromptMode(null);
      gooeyToast.error(errorMessage(err, t("confirmError")));
    },
  });

  const getItemTopic = (item: BulkSavePreviewItem) =>
    item.core_question_id in topicOverrides
      ? topicOverrides[item.core_question_id]
      : (item.topic_id ?? null);

  const getItemType = (item: BulkSavePreviewItem) =>
    item.core_question_id in typeOverrides
      ? typeOverrides[item.core_question_id]
      : (item.question_type ?? null);

  const getItemDifficulty = (item: BulkSavePreviewItem) =>
    item.core_question_id in difficultyOverrides
      ? difficultyOverrides[item.core_question_id]
      : (item.difficulty ?? null);

  const getItemTags = (item: BulkSavePreviewItem) =>
    item.core_question_id in tagOverrides
      ? tagOverrides[item.core_question_id]
      : (item.tags ?? []);

  // The level is the posting's, so it is never missing here.
  const missingFor = (item: BulkSavePreviewItem) =>
    missingRequired(required, {
      difficulty: getItemDifficulty(item),
      question_type: getItemType(item),
      level_id: "posting",
      topic_id: getItemTopic(item),
      labels: getItemTags(item),
    });
  const FIELD_LABEL = {
    difficulty: "difficulty",
    question_type: "type",
    level: "level",
    topic: "topic",
    labels: "labels",
  } as const;

  const isItemClassified = (item: BulkSavePreviewItem) =>
    Boolean(getItemTopic(item) && getItemType(item) && getItemDifficulty(item));

  const classifyKey = [
    ...reusableBankKeys.all(userId),
    "bulk-classify",
    postingId,
    coreQuestionIds,
  ];
  const applyClassify = (
    res: Awaited<ReturnType<typeof classifyBulkSave>>,
    baseItems: BulkSavePreviewItem[],
  ) => {
    const baseById = new Map(baseItems.map((i) => [i.core_question_id, i]));
    setTopicOverrides((prev) => {
      const next = { ...prev };
      for (const it of res.items) {
        if (
          !(it.core_question_id in next) &&
          !baseById.get(it.core_question_id)?.topic_id &&
          it.topic_id
        ) {
          next[it.core_question_id] = it.topic_id;
        }
      }
      return next;
    });
    setTypeOverrides((prev) => {
      const next = { ...prev };
      for (const it of res.items) {
        if (
          !(it.core_question_id in next) &&
          !baseById.get(it.core_question_id)?.question_type &&
          it.question_type
        ) {
          next[it.core_question_id] = it.question_type;
        }
      }
      return next;
    });
    setDifficultyOverrides((prev) => {
      const next = { ...prev };
      for (const it of res.items) {
        if (
          !(it.core_question_id in next) &&
          !baseById.get(it.core_question_id)?.difficulty &&
          it.difficulty
        ) {
          next[it.core_question_id] = it.difficulty;
        }
      }
      return next;
    });
    setTagOverrides((prev) => {
      const next = { ...prev };
      for (const it of res.items) {
        if (
          !(it.core_question_id in next) &&
          (baseById.get(it.core_question_id)?.tags.length ?? 0) === 0 &&
          it.tags.length > 0
        ) {
          next[it.core_question_id] = it.tags;
        }
      }
      return next;
    });
  };
  // Reopening the dialog restores the AI suggestions from the last run once the preview items are known,
  // so existing posting difficulty/classification is never overwritten.
  const [restored, setRestored] = useState(false);
  if (!restored && preview) {
    setRestored(true);
    const cached =
      cache.getQueryData<Awaited<ReturnType<typeof classifyBulkSave>>>(
        classifyKey,
      );
    if (cached) applyClassify(cached, preview.items);
  }

  // A double click lands before the button re-renders as disabled and would pay for two AI calls.
  const classifying = useRef(false);
  const classifyMut = useMutation({
    mutationFn: classifyBulkSave,
    onSettled: () => {
      classifying.current = false;
    },
    onSuccess: (res) => {
      cache.setQueryData(classifyKey, res);
      applyClassify(res, preview?.items ?? []);
      const fromBank = res.items.filter(
        (it) => it.basis === "your_bank",
      ).length;
      if (fromBank > 0) {
        gooeyToast.success(
          `${fromBank} of ${res.items.length} suggestions follow how you classified similar questions in your own bank.`,
        );
      }
      // "rules" means the AI did not answer for that question: never present keyword guesses as its work.
      const guessed = res.items.filter((it) => it.basis === "rules").length;
      if (guessed > 0) {
        gooeyToast.warning(
          `The AI is not available. ${guessed} ${guessed === 1 ? "suggestion comes" : "suggestions come"} from keyword rules: check ${guessed === 1 ? "it" : "them"}, or try again.`,
        );
      } else {
        gooeyToast.success(
          `AI categorized ${res.items.length} ${res.items.length === 1 ? "question" : "questions"}. Please review before saving.`,
        );
      }
    },
    onError: (err) => {
      gooeyToast.error(
        errorMessage(err, "Could not categorize questions with AI."),
      );
    },
  });

  const addItemTag = (item: BulkSavePreviewItem, explicitTag?: string) => {
    const raw = (explicitTag ?? tagDrafts[item.core_question_id] ?? "")
      .trim()
      .replace(/^#+/, "")
      .replace(/\s+/g, "-")
      .toLowerCase();
    if (!raw || runeLength(raw) > MAX_TAG_RUNES) return;
    const current = getItemTags(item);
    if (current.includes(raw) || current.length >= MAX_TAGS) {
      setTagDrafts((prev) => ({ ...prev, [item.core_question_id]: "" }));
      return;
    }
    setTagOverrides((prev) => ({
      ...prev,
      [item.core_question_id]: [...current, raw],
    }));
    setTagDrafts((prev) => ({ ...prev, [item.core_question_id]: "" }));
  };

  const removeItemTag = (item: BulkSavePreviewItem, tag: string) => {
    const current = getItemTags(item);
    setTagOverrides((prev) => ({
      ...prev,
      [item.core_question_id]: current.filter((x) => x !== tag),
    }));
  };

  const remainingItems = (preview?.items ?? []).filter(
    (item) => !removedIds[item.core_question_id],
  );
  const activeSaveItems = remainingItems.filter((item) => {
    const action =
      actionOverrides[item.core_question_id] ?? defaultAction(item);
    return action !== "skip";
  });
  const classifiedActiveItems = activeSaveItems.filter(isItemClassified);
  const unclassifiedActiveItems = activeSaveItems.filter(
    (item) => !isItemClassified(item),
  );

  const newItems = remainingItems.filter((i) => i.status === "new");
  const exactItems = remainingItems.filter(
    (i) => i.status === "exact_duplicate",
  );
  const semanticItems = remainingItems.filter(
    (i) => i.status === "semantic_duplicate",
  );
  const similarItems = remainingItems.filter((i) => i.status === "similar");
  const flaggedCount =
    exactItems.length + semanticItems.length + similarItems.length;
  const visibleItems = remainingItems.filter((item) => {
    if (flaggedCount === 0) return true;
    if (filterTab === "new") return item.status === "new";
    if (filterTab === "needs_decision") return item.status !== "new";
    return true;
  });

  // Mounting 50 rows at once (each has several selects) blocks the page for about two seconds, so the first rows
  // appear at once and the rest are added a few at a time, letting the browser paint and respond in between.
  const [shownRows, setShownRows] = useState(FIRST_ROWS);
  useEffect(() => {
    if (shownRows >= visibleItems.length) return;
    const id = window.setTimeout(() => setShownRows((n) => n + ROW_BATCH), 0);
    return () => window.clearTimeout(id);
  }, [shownRows, visibleItems.length]);
  const renderedItems = visibleItems.slice(0, shownRows);

  const newSaves = remainingItems.filter(
    (item) =>
      (actionOverrides[item.core_question_id] ?? defaultAction(item)) ===
      "save_new",
  );
  const incomplete = newSaves.filter((item) => missingFor(item).length > 0);
  const customMissing =
    newSaves.length > 0 &&
    requiredCustom.some((d) => {
      const v = custom[d.key];
      if (d.type === "boolean") return false;
      return Array.isArray(v)
        ? v.length === 0
        : v === undefined || v === null || v === "";
    });
  const blockedByRequired = incomplete.length > 0 || customMissing;

  const submitSave = (onlyClassified: boolean) => {
    if (!preview) return;
    const items: BulkSaveConfirmItemBody[] = preview.items.map((item) => {
      const removed = Boolean(removedIds[item.core_question_id]);
      const chosenAction =
        actionOverrides[item.core_question_id] ?? defaultAction(item);
      const shouldSkip =
        removed ||
        chosenAction === "skip" ||
        (onlyClassified && !isItemClassified(item));
      const action: DecisionAction = shouldSkip ? "skip" : chosenAction;

      const base: BulkSaveConfirmItemBody = {
        core_question_id: item.core_question_id,
        action,
      };
      if (action === "skip") return base;

      const itemTags = getItemTags(item).slice(0, MAX_TAGS);
      if (itemTags.length > 0) base.tags = itemTags;
      const chosenTopic = getItemTopic(item);
      if (chosenTopic !== null) base.topic_id = chosenTopic;
      const chosenDifficulty = getItemDifficulty(item);
      if (chosenDifficulty !== null) base.difficulty = chosenDifficulty;
      const chosenType = getItemType(item);
      if (chosenType !== null) base.question_type = chosenType;

      if (
        (action === "replace_old" || action === "merge_tags") &&
        item.existing
      ) {
        base.target_id = item.existing.id;
        base.expected_updated_at = item.existing.updated_at;
      }
      return base;
    });
    confirmMut.mutate({
      posting_id: postingId,
      preview_id: preview?.preview_id,
      items,
      ...(Object.keys(custom).length > 0 ? { custom_fields: custom } : {}),
    });
  };

  const activeCount = preview?.summary.active_count ?? 0;
  const maxCapacity = preview?.summary.max_capacity ?? 0;
  const remainingSlots = Math.max(0, maxCapacity - activeCount);
  const isPartialClassifiedBatch =
    classifiedActiveItems.length > 0 && unclassifiedActiveItems.length > 0;
  const effectiveSaveItems = isPartialClassifiedBatch
    ? classifiedActiveItems
    : activeSaveItems;
  const effectiveNewItems = effectiveSaveItems.filter(
    (item) =>
      (actionOverrides[item.core_question_id] ?? defaultAction(item)) ===
      "save_new",
  );
  const effectiveUpdateCount = effectiveSaveItems.filter((item) => {
    const a = actionOverrides[item.core_question_id] ?? defaultAction(item);
    return a === "replace_old" || a === "merge_tags";
  }).length;
  const newToSave = effectiveNewItems.length;
  const allNewToSave = activeSaveItems.filter(
    (item) =>
      (actionOverrides[item.core_question_id] ?? defaultAction(item)) ===
      "save_new",
  ).length;
  const allExceedsCapacity = preview !== null && allNewToSave > remainingSlots;
  const overBy = Math.max(0, newToSave - remainingSlots);
  const isCapacityExceeded = preview !== null && newToSave > remainingSlots;

  const keepFirstFittingNew = () => {
    if (remainingSlots <= 0) return;
    const excess = effectiveNewItems.slice(remainingSlots);
    const excessIds = excess.map((item) => item.core_question_id);
    setRemovedIds((prev) => {
      const next = { ...prev };
      for (const id of excessIds) {
        next[id] = true;
      }
      return next;
    });
    setRemovedOrder((prev) => [...prev, ...excessIds]);
    setConfirmPromptMode(null);
  };

  const handleSaveClick = () => {
    if (!preview || activeSaveItems.length === 0) return;
    if (isCapacityExceeded) {
      setConfirmPromptMode("capacity_exceeded");
      return;
    }
    if (isPartialClassifiedBatch) {
      setConfirmPromptMode("partial");
      return;
    }
    if (classifiedActiveItems.length === 0) {
      setConfirmPromptMode("none_classified");
      return;
    }
    submitSave(false);
  };

  const removeItem = (coreQuestionId: string) => {
    setRemovedIds((prev) => ({ ...prev, [coreQuestionId]: true }));
    setRemovedOrder((prev) => [
      ...prev.filter((id) => id !== coreQuestionId),
      coreQuestionId,
    ]);
  };

  const undoLastRemoved = () => {
    const lastId = removedOrder[removedOrder.length - 1];
    if (!lastId) return;
    setRemovedOrder((prev) => prev.slice(0, -1));
    setRemovedIds((prev) => {
      const next = { ...prev };
      delete next[lastId];
      return next;
    });
  };

  const restoreAllRemoved = () => {
    setRemovedIds({});
    setRemovedOrder([]);
  };

  const removedCount = (preview?.items ?? []).filter(
    (item) => removedIds[item.core_question_id],
  ).length;

  const replaceTargetOwners = new Map<string, string>();
  if (preview) {
    for (const item of remainingItems) {
      const action =
        actionOverrides[item.core_question_id] ?? defaultAction(item);
      if (
        (action === "replace_old" || action === "merge_tags") &&
        item.existing
      ) {
        replaceTargetOwners.set(item.existing.id, item.core_question_id);
      }
    }
  }
  const outcomeByCoreId = new Map(
    (confirmResult?.outcomes ?? []).map((o) => [o.core_question_id, o]),
  );

  // Row controls stay usable while the same-meaning check runs, so the questions can be classified meanwhile.
  const busy =
    previewQuery.isPending || confirmMut.isPending || classifyMut.isPending;

  return (
    <>
      <Dialog
        open
        onOpenChange={(isOpen) => !isOpen && !confirmMut.isPending && onClose()}
      >
        <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="border-b px-6 py-4 pr-14">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <DialogTitle className="text-xl font-bold tracking-tight">
                Save Questions to Bank
              </DialogTitle>
              {(previewQuery.isPending || checkingMeaning) && (
                <span
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand-primary/10 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-brand-primary-ink"
                  role="status"
                >
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                  {previewQuery.isPending
                    ? t("loadingPreview")
                    : t("checkingMeaning")}
                </span>
              )}
            </div>
            <DialogDescription className="sr-only">
              Save selected questions to your private Question Bank.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
            {previewQuery.isPending && (
              <div className="space-y-2.5 py-2" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-lg" />
                ))}
              </div>
            )}

            {previewQuery.isError && (
              <div
                role="alert"
                className="rounded-lg bg-tone-rose-soft p-4 text-sm text-destructive"
              >
                {errorMessage(previewQuery.error, t("previewError"))}
              </div>
            )}

            {semanticFailed && confirmResult === null && (
              <div
                role="alert"
                className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-tone-sun/25 bg-tone-sun-soft px-3.5 py-2.5 text-xs text-tone-sun"
              >
                <span className="flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  {tq("semanticFailed")}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0 cursor-pointer gap-1.5 text-xs"
                  onClick={() => void semanticQuery.refetch()}
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  {tq("retryCheck")}
                </Button>
              </div>
            )}

            {confirmResult && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-tone-sun/25 bg-tone-sun-soft p-3.5 text-sm text-foreground"
              >
                {t("outcomeSummaryWarning", {
                  saved: confirmResult.saved_count,
                  replaced: confirmResult.replaced_count,
                  skipped: confirmResult.skipped_count,
                  failed: confirmResult.failed_count,
                })}
              </div>
            )}

            {preview && (
              <div className="space-y-4">
                {confirmResult === null && requiredCustom.length > 0 && (
                  <fieldset className="mb-2 rounded-lg border px-3 pt-1 pb-3">
                    <legend className="px-1 text-xs font-semibold">
                      {tc("requiredForAll")}
                    </legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {requiredCustom.map((def) => (
                        <div key={def.id} className="space-y-1">
                          <p className="text-xs text-muted-foreground">
                            {def.name}
                          </p>
                          <CustomFieldEditor
                            def={def}
                            value={custom[def.key]}
                            disabled={busy}
                            onSave={(v) =>
                              setCustom((c) => ({ ...c, [def.key]: v }))
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </fieldset>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {confirmResult === null && remainingItems.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 rounded-full border-rolecue-brand/40 bg-rolecue-brand/8 px-3 text-xs font-medium text-rolecue-brand hover:bg-rolecue-brand/15"
                        disabled={busy}
                        onClick={() => {
                          if (classifying.current) return;
                          classifying.current = true;
                          classifyMut.mutate({
                            posting_id: postingId,
                            core_question_ids: remainingItems.map(
                              (i) => i.core_question_id,
                            ),
                          });
                        }}
                      >
                        {classifyMut.isPending ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="size-3.5" />
                        )}
                        {classifyMut.isPending
                          ? "Categorizing..."
                          : "Categorize with AI"}
                      </Button>
                    )}

                    {flaggedCount > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={filterTab === "all" ? "secondary" : "ghost"}
                          className="h-7 rounded-full px-3 text-xs"
                          onClick={() => setFilterTab("all")}
                        >
                          All ({remainingItems.length})
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            filterTab === "needs_decision"
                              ? "secondary"
                              : "ghost"
                          }
                          className="h-7 rounded-full px-3 text-xs text-tone-sun"
                          onClick={() => setFilterTab("needs_decision")}
                        >
                          Needs decision ({flaggedCount})
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={filterTab === "new" ? "secondary" : "ghost"}
                          className="h-7 rounded-full px-3 text-xs"
                          onClick={() => setFilterTab("new")}
                        >
                          {t("groupNew", { count: newItems.length })}
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs font-medium text-foreground tabular-nums">
                        {classifiedActiveItems.length} of{" "}
                        {remainingItems.length} classified
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {isCapacityExceeded ? (
                      <Badge
                        variant="outline"
                        className="gap-1 border-tone-rose/25 bg-tone-rose-soft font-medium text-tone-rose tabular-nums"
                      >
                        <AlertTriangle className="size-3" />
                        {remainingSlots} free · {overBy} over limit
                      </Badge>
                    ) : (
                      <span className="tabular-nums">
                        {t("capacityStatus", {
                          active: preview.summary.active_count,
                          max: preview.summary.max_capacity,
                        })}{" "}
                        ·{" "}
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-sm font-bold",
                            remainingSlots <=
                              Math.max(5, preview.summary.max_capacity * 0.1)
                              ? "bg-tone-sun-soft text-tone-sun"
                              : "bg-tone-mint-soft text-tone-mint",
                          )}
                        >
                          {remainingSlots} free
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                {removedCount > 0 && confirmResult === null && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2 text-xs">
                    <span className="text-muted-foreground tabular-nums">
                      {tq("removedBanner", { count: removedCount })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 cursor-pointer gap-1.5 text-xs"
                        onClick={undoLastRemoved}
                      >
                        <Undo2 className="size-3.5" aria-hidden />
                        {removedCount > 1 ? tq("undoLast") : tq("undoRemove")}
                      </Button>
                      {removedCount > 1 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 cursor-pointer text-xs"
                          onClick={restoreAllRemoved}
                        >
                          {tq("restoreAll")}
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {visibleItems.length === 0 ? (
                  <div className="space-y-3 rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                    <p>
                      {removedCount > 0
                        ? tq("allRemovedEmpty")
                        : "No questions left in this save batch. Close and reopen Save to Bank to reload unsaved questions."}
                    </p>
                    {removedCount > 0 && confirmResult === null && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="cursor-pointer gap-1.5"
                        onClick={restoreAllRemoved}
                      >
                        <Undo2 className="size-3.5" aria-hidden />
                        {tq("restoreAll")}
                      </Button>
                    )}
                  </div>
                ) : (
                  <TooltipProvider delayDuration={150}>
                    <div className="space-y-2.5">
                      {renderedItems.map((item) => {
                        const chosen =
                          actionOverrides[item.core_question_id] ??
                          defaultAction(item);
                        const canSaveNew = item.status !== "exact_duplicate";
                        const existingOwner = item.existing
                          ? replaceTargetOwners.get(item.existing.id)
                          : undefined;
                        const targetTakenByOther = Boolean(
                          existingOwner &&
                          existingOwner !== item.core_question_id,
                        );
                        const canReplace =
                          Boolean(item.existing) && !targetTakenByOther;
                        const outcome = outcomeByCoreId.get(
                          item.core_question_id,
                        );
                        const batchMatch = item.duplicate_of_core_question_id
                          ? preview.items.find(
                              (p) =>
                                p.core_question_id ===
                                item.duplicate_of_core_question_id,
                            )
                          : undefined;
                        const matchedQuestionText =
                          item.existing?.content ?? batchMatch?.content ?? null;
                        const currentTopic = getItemTopic(item);
                        const currentType = getItemType(item);
                        const currentDifficulty = getItemDifficulty(item);
                        const currentTags = getItemTags(item);
                        const classified = Boolean(
                          currentTopic && currentType && currentDifficulty,
                        );

                        return (
                          <div
                            key={item.core_question_id}
                            className="space-y-2 rounded-lg border bg-card p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {outcome && (
                                    <Badge
                                      variant={
                                        outcome.status.startsWith("failed_")
                                          ? "destructive"
                                          : outcome.status ===
                                              "skipped_capacity_limit"
                                            ? "outline"
                                            : "secondary"
                                      }
                                    >
                                      {t(`outcome.${outcome.status}`)}
                                    </Badge>
                                  )}
                                  {item.status === "new" && (
                                    <Badge
                                      variant="outline"
                                      className={`gap-1 ${READY_BADGE_CLASS}`}
                                    >
                                      <CheckCircle2 className="size-3" />
                                      {t("statusNew")}
                                    </Badge>
                                  )}
                                  {item.status === "exact_duplicate" && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Badge
                                          variant="outline"
                                          className="cursor-help gap-1 border-tone-rose/25 bg-tone-rose-soft font-medium text-tone-rose"
                                        >
                                          <Copy className="size-3" />
                                          {t("statusExact")}
                                        </Badge>
                                      </TooltipTrigger>
                                      <TooltipContent
                                        side="top"
                                        className="max-w-xs p-3 text-xs leading-relaxed"
                                      >
                                        <p>
                                          <span className="font-semibold">
                                            {item.existing
                                              ? "Exact duplicate of an existing question"
                                              : "Exact duplicate of an earlier question in this batch"}
                                          </span>
                                          {matchedQuestionText ? (
                                            <>
                                              :{" "}
                                              <span className="opacity-90">
                                                &ldquo;{matchedQuestionText}
                                                &rdquo;
                                              </span>
                                            </>
                                          ) : (
                                            "."
                                          )}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  )}
                                  {item.status === "semantic_duplicate" && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Badge
                                          variant="outline"
                                          className="cursor-help gap-1 border-tone-peach/25 bg-tone-peach-soft font-medium text-tone-peach"
                                        >
                                          <Sparkles className="size-3" />
                                          {t("statusSemantic", {
                                            percent: Math.round(
                                              (item.similarity_score ?? 0.9) *
                                                100,
                                            ),
                                          })}
                                        </Badge>
                                      </TooltipTrigger>
                                      <TooltipContent
                                        side="top"
                                        className="max-w-xs p-3 text-xs leading-relaxed"
                                      >
                                        <p>
                                          <span className="font-semibold">
                                            {(
                                              item.match_reason ||
                                              "Tests the same core concept as an existing question"
                                            ).replace(/\.$/, "")}
                                          </span>
                                          {matchedQuestionText ? (
                                            <>
                                              :{" "}
                                              <span className="opacity-90">
                                                &ldquo;{matchedQuestionText}
                                                &rdquo;
                                              </span>
                                            </>
                                          ) : (
                                            "."
                                          )}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  )}
                                  {item.status === "similar" && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Badge
                                          variant="outline"
                                          className="cursor-help gap-1 border-tone-sun/25 bg-tone-sun-soft font-medium text-tone-sun"
                                        >
                                          <Sparkles className="size-3" />
                                          {t("statusSimilar", {
                                            percent: Math.round(
                                              (item.similarity_score ?? 0) *
                                                100,
                                            ),
                                          })}
                                        </Badge>
                                      </TooltipTrigger>
                                      <TooltipContent
                                        side="top"
                                        className="max-w-xs p-3 text-xs leading-relaxed"
                                      >
                                        <p>
                                          <span className="font-semibold">
                                            {(
                                              item.match_reason ||
                                              `Close overlap (${Math.round((item.similarity_score ?? 0) * 100)}%) with ${item.existing ? "an existing question" : "another question in this batch"}`
                                            ).replace(/\.$/, "")}
                                          </span>
                                          {matchedQuestionText ? (
                                            <>
                                              :{" "}
                                              <span className="opacity-90">
                                                &ldquo;{matchedQuestionText}
                                                &rdquo;
                                              </span>
                                            </>
                                          ) : (
                                            "."
                                          )}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  )}
                                </div>

                                <p className="text-sm leading-snug font-medium text-foreground">
                                  {item.content}
                                </p>

                                {confirmResult === null &&
                                  newSaves.includes(item) &&
                                  missingFor(item).length > 0 && (
                                    <p className="pt-1 text-xs text-tone-rose">
                                      {tc("stillNeeded", {
                                        fields: missingFor(item)
                                          .map((f) => tc(FIELD_LABEL[f]))
                                          .join(", "),
                                      })}
                                    </p>
                                  )}
                                {/* Per-question classification controls: Topic, Type, Difficulty, #Tags */}
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  {(preview.topics?.length ?? 0) > 0 && (
                                    <TopicPicker
                                      topics={preview.topics ?? []}
                                      mode="id"
                                      compact
                                      value={currentTopic}
                                      onChange={(next) =>
                                        setTopicOverrides((prev) => ({
                                          ...prev,
                                          [item.core_question_id]: next,
                                        }))
                                      }
                                      placeholder={t("noTopic")}
                                      disabled={busy || confirmResult !== null}
                                    />
                                  )}

                                  <Select
                                    value={currentType ?? NONE_VALUE}
                                    onValueChange={(v) =>
                                      setTypeOverrides((prev) => ({
                                        ...prev,
                                        [item.core_question_id]:
                                          v === NONE_VALUE
                                            ? null
                                            : (v as ReusableBankQuestionType),
                                      }))
                                    }
                                    disabled={busy || confirmResult !== null}
                                  >
                                    <SelectTrigger
                                      aria-label={tq("typeAria")}
                                      className={`h-7 w-auto gap-1.5 rounded-full px-2.5 text-xs data-[size=default]:h-7 ${
                                        currentType
                                          ? "border-0 font-medium"
                                          : "border-dashed text-muted-foreground"
                                      }`}
                                      style={
                                        currentType
                                          ? chipStyle(
                                              bank.color(
                                                "question_type",
                                                currentType,
                                              ),
                                            )
                                          : undefined
                                      }
                                    >
                                      <SelectValue
                                        placeholder={tq("typePlaceholder")}
                                      />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value={NONE_VALUE}>
                                        {tq("noType")}
                                      </SelectItem>
                                      {bank
                                        .pickable("question_type", currentType)
                                        .map((o) => (
                                          <SelectItem key={o.key} value={o.key}>
                                            {bank.nameOf(o)}
                                          </SelectItem>
                                        ))}
                                    </SelectContent>
                                  </Select>

                                  <Select
                                    value={currentDifficulty ?? NONE_VALUE}
                                    onValueChange={(v) =>
                                      setDifficultyOverrides((prev) => ({
                                        ...prev,
                                        [item.core_question_id]:
                                          v === NONE_VALUE
                                            ? null
                                            : (v as ReusableBankDifficulty),
                                      }))
                                    }
                                    disabled={busy || confirmResult !== null}
                                  >
                                    <SelectTrigger
                                      aria-label={tq("difficultyAria")}
                                      className={`h-7 w-auto gap-1.5 rounded-full px-2.5 text-xs data-[size=default]:h-7 ${
                                        currentDifficulty
                                          ? "border-0 font-medium"
                                          : "border-dashed text-muted-foreground"
                                      }`}
                                      style={
                                        currentDifficulty
                                          ? chipStyle(
                                              bank.color(
                                                "difficulty",
                                                currentDifficulty,
                                              ),
                                            )
                                          : undefined
                                      }
                                    >
                                      <SelectValue
                                        placeholder={tq(
                                          "difficultyPlaceholder",
                                        )}
                                      />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value={NONE_VALUE}>
                                        {tq("noDifficulty")}
                                      </SelectItem>
                                      {bank
                                        .pickable(
                                          "difficulty",
                                          currentDifficulty,
                                        )
                                        .map((o) => (
                                          <SelectItem key={o.key} value={o.key}>
                                            {bank.nameOf(o)}
                                          </SelectItem>
                                        ))}
                                    </SelectContent>
                                  </Select>

                                  {currentTags.map((tag) => (
                                    <Badge
                                      key={tag}
                                      variant="outline"
                                      className={`h-6 gap-1 rounded-full pr-1.5 pl-2 text-xs ${TECH_TAG_BADGE_CLASS}`}
                                    >
                                      #{tag}
                                      {confirmResult === null && (
                                        <button
                                          type="button"
                                          aria-label={`Remove tag ${tag}`}
                                          className="rounded-full p-0.5 hover:bg-tone-sky-soft"
                                          onClick={() =>
                                            removeItemTag(item, tag)
                                          }
                                        >
                                          <X className="size-2.5" />
                                        </button>
                                      )}
                                    </Badge>
                                  ))}

                                  {confirmResult === null &&
                                    currentTags.length < MAX_TAGS &&
                                    (() => {
                                      const draft =
                                        tagDrafts[item.core_question_id] ?? "";
                                      const q = draft
                                        .trim()
                                        .replace(/^#+/, "")
                                        .toLowerCase();
                                      const isFocused =
                                        focusedTagInputId ===
                                        item.core_question_id;
                                      const suggestions = isFocused
                                        ? tagPool
                                            .filter(
                                              (tg) =>
                                                !currentTags.includes(tg) &&
                                                (q === "" || tg.includes(q)),
                                            )
                                            .sort((a, b) => {
                                              const aStarts =
                                                q !== "" && a.startsWith(q)
                                                  ? 0
                                                  : 1;
                                              const bStarts =
                                                q !== "" && b.startsWith(q)
                                                  ? 0
                                                  : 1;
                                              if (aStarts !== bStarts)
                                                return aStarts - bStarts;
                                              const aOwn = ownBankTagSet.has(a)
                                                ? 0
                                                : 1;
                                              const bOwn = ownBankTagSet.has(b)
                                                ? 0
                                                : 1;
                                              return aOwn - bOwn;
                                            })
                                            .slice(0, 8)
                                        : [];

                                      return (
                                        <div className="relative inline-flex items-center gap-1">
                                          <Input
                                            value={draft}
                                            placeholder="+ tag"
                                            disabled={busy}
                                            className="h-6 w-28 rounded-full px-2.5 text-xs"
                                            onFocus={() =>
                                              setFocusedTagInputId(
                                                item.core_question_id,
                                              )
                                            }
                                            onBlur={() =>
                                              setTimeout(() => {
                                                setFocusedTagInputId((cur) =>
                                                  cur === item.core_question_id
                                                    ? null
                                                    : cur,
                                                );
                                              }, 150)
                                            }
                                            onChange={(e) =>
                                              setTagDrafts((prev) => ({
                                                ...prev,
                                                [item.core_question_id]:
                                                  e.target.value,
                                              }))
                                            }
                                            onKeyDown={(e) => {
                                              if (
                                                e.key === "Enter" ||
                                                e.key === ","
                                              ) {
                                                e.preventDefault();
                                                addItemTag(item);
                                              } else if (e.key === "Escape") {
                                                setFocusedTagInputId(null);
                                              }
                                            }}
                                          />
                                          {draft.trim() && (
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="icon"
                                              className="size-6 rounded-full"
                                              aria-label="Add tag"
                                              onMouseDown={(e) =>
                                                e.preventDefault()
                                              }
                                              onClick={() => addItemTag(item)}
                                            >
                                              <Plus className="size-3" />
                                            </Button>
                                          )}
                                          {isFocused &&
                                            suggestions.length > 0 && (
                                              <div className="absolute top-full left-0 z-50 mt-1 w-48 overflow-hidden rounded-lg border bg-popover p-1 shadow-md">
                                                <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
                                                  Recommended tags
                                                </p>
                                                <div className="max-h-44 overflow-y-auto">
                                                  {suggestions.map((sg) => (
                                                    <button
                                                      key={sg}
                                                      type="button"
                                                      onMouseDown={(e) => {
                                                        e.preventDefault();
                                                        addItemTag(item, sg);
                                                      }}
                                                      className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1 text-left text-xs text-popover-foreground hover:bg-accent"
                                                    >
                                                      <span className="truncate font-medium text-tone-sky">
                                                        #{sg}
                                                      </span>
                                                      {ownBankTagSet.has(
                                                        sg,
                                                      ) && (
                                                        <span className="ml-1 shrink-0 text-xs text-muted-foreground">
                                                          Bank
                                                        </span>
                                                      )}
                                                    </button>
                                                  ))}
                                                </div>
                                              </div>
                                            )}
                                        </div>
                                      );
                                    })()}
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                {item.status !== "new" && (
                                  <Select
                                    value={chosen}
                                    onValueChange={(v) =>
                                      setActionOverrides((prev) => ({
                                        ...prev,
                                        [item.core_question_id]:
                                          v as DecisionAction,
                                      }))
                                    }
                                    disabled={busy || confirmResult !== null}
                                  >
                                    <SelectTrigger
                                      className={`w-44 rounded-full text-xs font-medium ${
                                        chosen === "save_new"
                                          ? "border-tone-mint/25 bg-tone-mint-soft text-tone-mint"
                                          : chosen === "replace_old" ||
                                              chosen === "merge_tags"
                                            ? "border-tone-sky/25 bg-tone-sky-soft text-tone-sky"
                                            : "border-border text-muted-foreground"
                                      }`}
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {canSaveNew && (
                                        <SelectItem value="save_new">
                                          {t("actionSaveNew")}
                                        </SelectItem>
                                      )}
                                      {canReplace && (
                                        <SelectItem value="replace_old">
                                          {t("actionReplaceOld")}
                                        </SelectItem>
                                      )}
                                      {canReplace && (
                                        <SelectItem value="merge_tags">
                                          {t("actionMergeTags")}
                                        </SelectItem>
                                      )}
                                      <SelectItem value="skip">
                                        {t("actionSkip")}
                                      </SelectItem>
                                    </SelectContent>
                                  </Select>
                                )}
                                {confirmResult === null && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                    aria-label="Remove from save list"
                                    title="Remove from save list"
                                    disabled={busy}
                                    onClick={() =>
                                      removeItem(item.core_question_id)
                                    }
                                  >
                                    <Trash2 className="size-4" />
                                  </Button>
                                )}
                              </div>
                            </div>

                            {item.match_reason && (
                              <p className="rounded-md border border-tone-sun/25 bg-tone-sun-soft px-2.5 py-1.5 text-xs text-tone-sun">
                                <span className="font-semibold">
                                  {t("aiMatchReason")}:{" "}
                                </span>
                                {item.match_reason}
                              </p>
                            )}

                            {targetTakenByOther && (
                              <p className="text-xs text-muted-foreground">
                                {t("duplicateTargetHint")}
                              </p>
                            )}

                            {item.existing && (
                              <div className="rounded-md bg-muted/40 p-2.5 text-xs">
                                <span className="font-medium text-muted-foreground">
                                  {t("existingInBank")}:{" "}
                                </span>
                                <span className="text-foreground">
                                  {item.existing.content}
                                </span>
                              </div>
                            )}
                            {!item.existing && batchMatch && (
                              <div className="rounded-md bg-muted/40 p-2.5 text-xs">
                                <span className="font-medium text-muted-foreground">
                                  {t("duplicateInBatch")}:{" "}
                                </span>
                                <span className="text-foreground">
                                  {batchMatch.content}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </TooltipProvider>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 flex-wrap items-center gap-2.5 border-t bg-muted/30 px-6 py-4 sm:justify-between">
            {preview && confirmResult === null ? (
              <p
                className={`text-xs tabular-nums ${
                  isCapacityExceeded
                    ? "font-semibold text-tone-rose"
                    : "text-muted-foreground"
                }`}
              >
                {blockedByRequired
                  ? tc("stillToFill", { count: incomplete.length })
                  : isCapacityExceeded
                    ? `Saving ${newToSave} new — remove ${overBy} to save`
                    : `Saving ${newToSave} new${
                        effectiveUpdateCount > 0
                          ? ` · ${effectiveUpdateCount} replace/merge (0 slots)`
                          : ""
                      }`}
              </p>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2.5">
              {confirmResult ? (
                <Button onClick={onClose}>{t("close")}</Button>
              ) : (
                <>
                  <Button
                    variant="outline"
                    disabled={confirmMut.isPending}
                    onClick={onClose}
                  >
                    {t("cancel")}
                  </Button>
                  <Button
                    disabled={
                      busy ||
                      checkingMeaning ||
                      !preview ||
                      activeSaveItems.length === 0 ||
                      blockedByRequired
                    }
                    onClick={handleSaveClick}
                  >
                    {confirmMut.isPending
                      ? t("saving")
                      : isPartialClassifiedBatch
                        ? `Save ${classifiedActiveItems.length} classified`
                        : t("confirmAction")}
                  </Button>
                </>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Partial / unclassified batch: one small confirmation, three clear choices */}
      <ConfirmDialog
        open={
          confirmPromptMode === "partial" ||
          confirmPromptMode === "none_classified"
        }
        tone="primary"
        title={
          confirmPromptMode === "partial"
            ? tq("partialTitle", { count: classifiedActiveItems.length })
            : tq("noneClassifiedTitle")
        }
        description={
          confirmPromptMode === "partial"
            ? tq("partialDescription", {
                classified: classifiedActiveItems.length,
                total: activeSaveItems.length,
                unclassified: unclassifiedActiveItems.length,
              })
            : tq("noneClassifiedDescription", {
                total: activeSaveItems.length,
              })
        }
        cancelLabel={tq("cancel")}
        pending={confirmMut.isPending}
        onCancel={() => setConfirmPromptMode(null)}
        confirmLabel={
          confirmPromptMode === "partial"
            ? tq("saveClassified", { count: classifiedActiveItems.length })
            : undefined
        }
        onConfirm={() => submitSave(true)}
      >
        <Button
          type="button"
          variant={confirmPromptMode === "partial" ? "outline" : "default"}
          className="h-10 cursor-pointer"
          disabled={
            confirmMut.isPending ||
            (confirmPromptMode === "partial" && allExceedsCapacity)
          }
          title={
            confirmPromptMode === "partial" && allExceedsCapacity
              ? tq("saveAllOverCapacity", {
                  need: allNewToSave,
                  free: remainingSlots,
                })
              : undefined
          }
          onClick={() => submitSave(false)}
        >
          {confirmMut.isPending
            ? t("saving")
            : tq("saveAllAnyway", { count: activeSaveItems.length })}
        </Button>
      </ConfirmDialog>

      {/* Confirmation / Capacity Overflow popup */}
      <Dialog
        open={confirmPromptMode === "capacity_exceeded"}
        onOpenChange={(isOpen) =>
          !isOpen && !confirmMut.isPending && setConfirmPromptMode(null)
        }
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {confirmPromptMode === "capacity_exceeded" && (
                <AlertTriangle className="size-5 shrink-0 text-tone-rose" />
              )}
              {confirmPromptMode === "capacity_exceeded"
                ? tq("capacityExceededTitle")
                : confirmPromptMode === "partial"
                  ? tq("partialTitle", { count: classifiedActiveItems.length })
                  : tq("noneClassifiedTitle")}
            </DialogTitle>
            <DialogDescription>
              {confirmPromptMode === "capacity_exceeded"
                ? remainingSlots > 0
                  ? tq("capacityExceededSomeFree", {
                      remaining: remainingSlots,
                      active: activeCount,
                      max: maxCapacity,
                      newCount: newToSave,
                      overBy,
                    })
                  : tq("capacityExceededNoneFree", {
                      active: activeCount,
                      max: maxCapacity,
                    })
                : confirmPromptMode === "partial"
                  ? tq("partialDescription", {
                      classified: classifiedActiveItems.length,
                      total: activeSaveItems.length,
                      unclassified: unclassifiedActiveItems.length,
                    })
                  : tq("noneClassifiedDescription", {
                      total: activeSaveItems.length,
                    })}
            </DialogDescription>
          </DialogHeader>

          {confirmPromptMode === "capacity_exceeded" && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted p-3 text-center tabular-nums">
                <div>
                  <p className="text-xs text-muted-foreground">
                    {tq("freeSlots")}
                  </p>
                  <p className="text-lg font-bold text-foreground">
                    {remainingSlots}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {activeCount} / {maxCapacity}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {tq("newToSave")}
                  </p>
                  <p className="text-lg font-bold text-foreground">
                    {newToSave}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {tq("mustRemove")}
                  </p>
                  <p className="text-lg font-bold text-tone-rose">{overBy}</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {tq.rich("capacityTip", {
                  replace: (chunks) => <strong>{chunks}</strong>,
                  merge: (chunks) => <strong>{chunks}</strong>,
                })}
              </p>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2">
            {confirmPromptMode === "capacity_exceeded" ? (
              <>
                {remainingSlots > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={keepFirstFittingNew}
                  >
                    {tq("keepFirstNew", { count: remainingSlots })}
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={() => setConfirmPromptMode(null)}
                >
                  {tq("reviewAdjustBatch")}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={confirmMut.isPending}
                  onClick={() => setConfirmPromptMode(null)}
                >
                  {tq("cancel")}
                </Button>
                {confirmPromptMode === "partial" ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="cursor-pointer"
                      disabled={confirmMut.isPending || allExceedsCapacity}
                      title={
                        allExceedsCapacity
                          ? tq("saveAllOverCapacity", {
                              need: allNewToSave,
                              free: remainingSlots,
                            })
                          : undefined
                      }
                      onClick={() => submitSave(false)}
                    >
                      {confirmMut.isPending
                        ? t("saving")
                        : tq("saveAllAnyway", {
                            count: activeSaveItems.length,
                          })}
                    </Button>
                    <Button
                      type="button"
                      className="cursor-pointer"
                      disabled={confirmMut.isPending}
                      onClick={() => submitSave(true)}
                    >
                      {confirmMut.isPending
                        ? t("saving")
                        : tq("saveClassified", {
                            count: classifiedActiveItems.length,
                          })}
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={confirmMut.isPending}
                    onClick={() => submitSave(false)}
                  >
                    {confirmMut.isPending
                      ? t("saving")
                      : tq("saveAllAnyway", { count: activeSaveItems.length })}
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
