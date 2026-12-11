"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useForm, Controller, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "goey-toast";
import { X } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Rubric } from "@/features/rubrics/schemas/rubric-schema";
import { apiError } from "@/features/recruiter/job-postings/utils/api-error";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  createReusableQuestion,
  extractDuplicateConflict,
  reusableBankKeys,
  updateReusableQuestion,
  type ParsedDuplicateConflict,
} from "../api/reusable-bank";
import {
  createReusableQuestionFormSchema,
  MAX_ANSWER_RUNES,
  MAX_ANSWER_WORDS,
  MAX_QUESTION_RUNES,
  MAX_TAG_RUNES,
  MAX_TAGS,
  reusableBankDifficulties,
  reusableBankQuestionTypes,
  runeLength,
  SENIORITY_LEVEL_OPTIONS,
  wordCount,
  type ReusableBankDifficulty,
  type ReusableBankQuestionType,
  type ReusableQuestion,
  type ReusableQuestionFormValues,
} from "../schemas/reusable-bank-schema";
import { QUESTION_TYPE_META } from "../utils/badge-styles";
import { DuplicateConflictDialog } from "./duplicate-conflict-dialog";

const NONE_VALUE = "__none__";

function formDefaults(
  question: ReusableQuestion | null,
  activeRubricIds: Set<string>,
): ReusableQuestionFormValues {
  if (!question) {
    return {
      content: "",
      tags: [],
      level_id: "",
      difficulty: "",
      question_type: "",
      rubric_id: "",
      expected_answer: "",
    };
  }
  const usableRubricId =
    question.rubric_id &&
    !question.rubric_needs_update &&
    (activeRubricIds.size === 0 || activeRubricIds.has(question.rubric_id))
      ? question.rubric_id
      : "";
  return {
    content: question.content,
    tags: question.tags ?? [],
    level_id: question.level_id ?? "",
    difficulty: question.difficulty ?? "",
    question_type: question.question_type ?? "",
    rubric_id: usableRubricId,
    expected_answer: question.expected_answer ?? "",
  };
}

type QuestionEditorDialogProps = {
  open: boolean;
  userId: string;
  question: ReusableQuestion | null;
  rubrics: Rubric[];
  knownTags: string[];
  onClose: () => void;
};

export function QuestionEditorDialog(props: QuestionEditorDialogProps) {
  if (!props.open) return null;
  return (
    <QuestionEditorDialogInner
      key={
        props.question
          ? `${props.question.id}:${props.question.updated_at}`
          : "new"
      }
      userId={props.userId}
      question={props.question}
      rubrics={props.rubrics}
      knownTags={props.knownTags}
      onClose={props.onClose}
    />
  );
}

function QuestionEditorDialogInner({
  userId,
  question,
  rubrics,
  knownTags,
  onClose,
}: Omit<QuestionEditorDialogProps, "open">) {
  const t = useTranslations("recruiter.reusableBank.editor");
  const tp = useTranslations("recruiter.postings");
  const errorMessage = useApiErrorMessage();
  const cache = useQueryClient();

  const [tagDraft, setTagDraft] = useState("");
  const [tagInputError, setTagInputError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ParsedDuplicateConflict | null>(
    null,
  );

  const activeRubricIds = useMemo(
    () => new Set(rubrics.map((r) => r.id)),
    [rubrics],
  );
  const schema = useMemo(
    () =>
      createReusableQuestionFormSchema({
        contentRequired: t("validation.contentRequired"),
        contentMax: t("validation.contentMax", { max: MAX_QUESTION_RUNES }),
        tagLength: t("validation.tagLength", { max: MAX_TAG_RUNES }),
        tagsMax: t("validation.tagsMax", { max: MAX_TAGS }),
        answerMaxChars: t("validation.answerMaxChars", {
          max: MAX_ANSWER_RUNES,
        }),
        answerMaxWords: t("validation.answerMaxWords", {
          max: MAX_ANSWER_WORDS,
        }),
      }),
    [t],
  );

  const form = useForm<ReusableQuestionFormValues>({
    resolver: zodResolver(schema),
    defaultValues: formDefaults(question, activeRubricIds),
  });
  const hadArchivedRubric = Boolean(
    question?.rubric_id &&
    (question.rubric_needs_update ||
      (activeRubricIds.size > 0 && !activeRubricIds.has(question.rubric_id))),
  );

  const contentVal = useWatch({ control: form.control, name: "content" });
  const answerVal = useWatch({
    control: form.control,
    name: "expected_answer",
  });
  const tagsVal = useWatch({ control: form.control, name: "tags" });

  const invalidate = () => {
    void cache.invalidateQueries({ queryKey: reusableBankKeys.all(userId) });
  };

  const createMut = useMutation({
    mutationFn: createReusableQuestion,
    onSuccess: () => {
      invalidate();
      setConflict(null);
      gooeyToast.success(t("createdToast"));
      onClose();
    },
    onError: (err) => {
      const parsed = extractDuplicateConflict(err);
      if (parsed) {
        setConflict(parsed);
        return;
      }
      gooeyToast.error(errorMessage(err, t("saveError")));
    },
  });

  const updateMut = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: Parameters<typeof updateReusableQuestion>[1];
    }) => updateReusableQuestion(id, body),
    onSuccess: () => {
      invalidate();
      setConflict(null);
      gooeyToast.success(t("updatedToast"));
      onClose();
    },
    onError: (err) => {
      const parsed = extractDuplicateConflict(err);
      if (parsed) {
        setConflict(parsed);
        return;
      }
      const { code } = apiError(err);
      if (code === "QUESTION_BANK_STALE") {
        invalidate();
        setConflict(null);
      }
      gooeyToast.error(errorMessage(err, t("saveError")));
    },
  });

  const busy = createMut.isPending || updateMut.isPending;

  const addTag = (raw: string) => {
    const cleaned = raw.trim().replace(/\s+/g, " ").toLowerCase();
    if (!cleaned) return;
    if (runeLength(cleaned) > MAX_TAG_RUNES) {
      setTagInputError(t("validation.tagLength", { max: MAX_TAG_RUNES }));
      return;
    }
    setTagInputError(null);
    if (tagsVal.includes(cleaned) || tagsVal.length >= MAX_TAGS) {
      setTagDraft("");
      return;
    }
    form.setValue("tags", [...tagsVal, cleaned], { shouldValidate: true });
    setTagDraft("");
  };

  const removeTag = (target: string) => {
    form.setValue(
      "tags",
      tagsVal.filter((tag) => tag !== target),
      { shouldValidate: true },
    );
  };

  const buildPayload = (values: ReusableQuestionFormValues) => ({
    content: values.content.trim(),
    tags: values.tags,
    level_id: values.level_id || null,
    difficulty: (values.difficulty || null) as ReusableBankDifficulty | null,
    question_type: (values.question_type ||
      null) as ReusableBankQuestionType | null,
    rubric_id: values.rubric_id || null,
    expected_answer: values.expected_answer.trim() || null,
  });

  const onSubmit = form.handleSubmit((values) => {
    const payload = buildPayload(values);
    if (question) {
      updateMut.mutate({
        id: question.id,
        body: {
          expected_updated_at: question.updated_at,
          ...payload,
        },
      });
      return;
    }
    createMut.mutate(payload);
  });

  const handleSaveAnyway = () => {
    const values = form.getValues();
    createMut.mutate({ ...buildPayload(values), allow_similar: true });
  };

  const handleReplaceExisting = () => {
    if (!conflict) return;
    const values = form.getValues();
    const payload = buildPayload(values);
    const mergedTags = Array.from(
      new Set([...conflict.details.existing.tags, ...payload.tags]),
    ).slice(0, MAX_TAGS);
    updateMut.mutate({
      id: conflict.details.existing.id,
      body: {
        expected_updated_at: conflict.details.existing.updated_at,
        content: payload.content,
        tags: mergedTags,
        ...(payload.level_id ? { level_id: payload.level_id } : {}),
        ...(payload.difficulty ? { difficulty: payload.difficulty } : {}),
        ...(payload.rubric_id ? { rubric_id: payload.rubric_id } : {}),
        ...(payload.expected_answer
          ? { expected_answer: payload.expected_answer }
          : {}),
      },
    });
  };

  const suggestedTags = knownTags
    .filter(
      (tag) =>
        !tagsVal.includes(tag) &&
        (!tagDraft.trim() || tag.includes(tagDraft.trim().toLowerCase())),
    )
    .slice(0, 8);

  return (
    <>
      <Dialog open onOpenChange={(isOpen) => !isOpen && !busy && onClose()}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto p-6 sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {question ? t("editTitle") : t("createTitle")}
            </DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={onSubmit} className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="rb-content">{t("contentLabel")}</Label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {runeLength(contentVal)} / {MAX_QUESTION_RUNES}
                </span>
              </div>
              <Textarea
                id="rb-content"
                rows={3}
                placeholder={t("contentPlaceholder")}
                disabled={busy}
                {...form.register("content")}
              />
              {form.formState.errors.content && (
                <p role="alert" className="text-xs text-destructive">
                  {form.formState.errors.content.message}
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="rb-level">{t("seniorityLabel")}</Label>
                <Controller
                  control={form.control}
                  name="level_id"
                  render={({ field }) => (
                    <Select
                      value={field.value || NONE_VALUE}
                      onValueChange={(v) =>
                        field.onChange(v === NONE_VALUE ? "" : v)
                      }
                      disabled={busy}
                    >
                      <SelectTrigger id="rb-level">
                        <SelectValue placeholder={t("seniorityAny")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_VALUE}>
                          {t("notSet")}
                        </SelectItem>
                        {SENIORITY_LEVEL_OPTIONS.map((lvl) => (
                          <SelectItem key={lvl.id} value={lvl.id}>
                            {tp(`level.${lvl.slug}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="rb-difficulty">{t("difficultyLabel")}</Label>
                <Controller
                  control={form.control}
                  name="difficulty"
                  render={({ field }) => (
                    <Select
                      value={field.value || NONE_VALUE}
                      onValueChange={(v) =>
                        field.onChange(v === NONE_VALUE ? "" : v)
                      }
                      disabled={busy}
                    >
                      <SelectTrigger id="rb-difficulty">
                        <SelectValue placeholder={t("notSet")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_VALUE}>
                          {t("notSet")}
                        </SelectItem>
                        {reusableBankDifficulties.map((d) => (
                          <SelectItem key={d} value={d}>
                            {t(`difficulty.${d}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="rb-question-type">Question type</Label>
                <Controller
                  control={form.control}
                  name="question_type"
                  render={({ field }) => (
                    <Select
                      value={field.value || NONE_VALUE}
                      onValueChange={(v) =>
                        field.onChange(v === NONE_VALUE ? "" : v)
                      }
                      disabled={busy}
                    >
                      <SelectTrigger id="rb-question-type">
                        <SelectValue placeholder={t("notSet")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_VALUE}>
                          {t("notSet")}
                        </SelectItem>
                        {reusableBankQuestionTypes.map((qt) => (
                          <SelectItem key={qt} value={qt}>
                            {QUESTION_TYPE_META[qt].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rb-rubric">{t("scoringGuideLabel")}</Label>
              <Controller
                control={form.control}
                name="rubric_id"
                render={({ field }) => (
                  <Select
                    value={field.value || NONE_VALUE}
                    onValueChange={(v) =>
                      field.onChange(v === NONE_VALUE ? "" : v)
                    }
                    disabled={busy}
                  >
                    <SelectTrigger id="rb-rubric">
                      <SelectValue placeholder={t("scoringGuidePlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE}>{t("notSet")}</SelectItem>
                      {rubrics.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <p className="text-xs text-muted-foreground">
                {t("scoringGuideHint")}
              </p>
              {hadArchivedRubric && (
                <p
                  role="status"
                  className="text-xs text-amber-600 dark:text-amber-400"
                >
                  {t("archivedScoringGuideNotice")}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="rb-answer">{t("referenceAnswerLabel")}</Label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t("wordCounter", {
                    words: wordCount(answerVal),
                    maxWords: MAX_ANSWER_WORDS,
                    chars: runeLength(answerVal),
                    maxChars: MAX_ANSWER_RUNES,
                  })}
                </span>
              </div>
              <Textarea
                id="rb-answer"
                rows={4}
                placeholder={t("referenceAnswerPlaceholder")}
                disabled={busy}
                {...form.register("expected_answer")}
              />
              {form.formState.errors.expected_answer && (
                <p role="alert" className="text-xs text-destructive">
                  {form.formState.errors.expected_answer.message}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="rb-tags">{t("tagsLabel")}</Label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {tagsVal.length} / {MAX_TAGS}
                </span>
              </div>
              <div className="flex gap-2">
                <Input
                  id="rb-tags"
                  value={tagDraft}
                  placeholder={t("tagsPlaceholder")}
                  disabled={busy || tagsVal.length >= MAX_TAGS}
                  onChange={(e) => {
                    setTagDraft(e.target.value);
                    if (tagInputError) setTagInputError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      addTag(tagDraft);
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    busy || !tagDraft.trim() || tagsVal.length >= MAX_TAGS
                  }
                  onClick={() => addTag(tagDraft)}
                >
                  {t("addTag")}
                </Button>
              </div>
              {(tagInputError ||
                form.formState.errors.tags?.message ||
                (Array.isArray(form.formState.errors.tags) &&
                  form.formState.errors.tags.find((item) => item?.message)
                    ?.message)) && (
                <p role="alert" className="text-xs text-destructive">
                  {tagInputError ??
                    form.formState.errors.tags?.message ??
                    (Array.isArray(form.formState.errors.tags)
                      ? form.formState.errors.tags.find((item) => item?.message)
                          ?.message
                      : null)}
                </p>
              )}
              {tagsVal.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {tagsVal.map((tag) => (
                    <Badge
                      key={tag}
                      variant="secondary"
                      className="flex items-center gap-1"
                    >
                      {tag}
                      <button
                        type="button"
                        aria-label={t("removeTag", { tag })}
                        className="rounded-full p-0.5 hover:bg-muted"
                        onClick={() => removeTag(tag)}
                      >
                        <X className="size-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
              {suggestedTags.length > 0 && tagsVal.length < MAX_TAGS && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-xs text-muted-foreground">
                    {t("suggestedTags")}
                  </span>
                  {suggestedTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      onClick={() => addTag(tag)}
                    >
                      + {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={onClose}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={busy}>
                {question ? t("saveChanges") : t("createAction")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DuplicateConflictDialog
        conflict={conflict}
        draftContent={contentVal}
        draftAnswer={answerVal}
        draftTags={tagsVal}
        busy={busy}
        onClose={() => setConflict(null)}
        onReplaceExisting={handleReplaceExisting}
        onSaveAnyway={handleSaveAnyway}
      />
    </>
  );
}
