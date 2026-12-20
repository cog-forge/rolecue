"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  CheckCircle2,
  Circle,
  ClipboardCheck,
  FileQuestion,
  MessageSquareText,
  SlidersHorizontal,
  Tag,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import {
  MotionFade,
  MotionStagger,
  MotionStaggerItem,
} from "@/components/motion";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { routes } from "@/config/routes";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes-guard";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  createReusableQuestion,
  extractDuplicateConflict,
  listReusableBankTopics,
  reusableBankKeys,
  type ParsedDuplicateConflict,
} from "@/features/recruiter/reusable-bank/api/reusable-bank";
import { DuplicateConflictDialog } from "@/features/recruiter/reusable-bank/components/duplicate-conflict-dialog";
import { TopicPicker } from "@/features/recruiter/reusable-bank/components/topic-picker";
import { listActiveRubrics, rubricKeys } from "@/features/rubrics/api/rubrics";
import { FieldError } from "@/components/ui/field";
import { useServerFieldErrors } from "@/lib/forms/use-server-field-errors";
import type { ServerFieldIssue } from "@/lib/forms/server-field-errors";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import {
  listCustomFields,
  listLabels,
  getQuestion,
  patchQuestion,
  qbankKeys,
} from "../api/qbank2";
import { CustomFieldEditor } from "./question-detail";
import type { BankOption, LabelRef, RequirableField } from "../api/types";
import { useBankOptions, useBankPrefs } from "../hooks/use-bank-options";
import { dotStyle } from "../utils/colors";
import { missingRequired } from "../utils/options";
import { sameQuestionText } from "../utils/duplicate";
import { LabelChip } from "./label-chip";
import { LabelPicker } from "./label-picker";
import { UsageBanner, useBankUsage } from "./usage-banner";

const NONE = "__none__";
const wordCount = (v: string) => (v.trim() ? v.trim().split(/\s+/).length : 0);

type Draft = {
  content: string;
  answer: string;
  rubricId: string;
  topicId: string | null;
  levelId: string;
  difficulty: string;
  type: string;
  labels: LabelRef[];
};
const EMPTY: Draft = {
  content: "",
  answer: "",
  rubricId: "",
  topicId: null,
  levelId: "",
  difficulty: "",
  type: "",
  labels: [],
};

// The editor's name for a field the API refused: the answer is `answer` here, labels are picked as tags.
function createFieldName(issue: ServerFieldIssue) {
  if (issue.field === "expected_answer") return "answer";
  if (issue.field === "content" || issue.field.startsWith("custom_fields."))
    return issue.field;
  return null;
}

export function CreateQuestion() {
  const t = useTranslations("qbank.create");
  const tLeave = useTranslations("qbank.create.leaveDialog");
  const bank = useBankOptions();
  const { prefs, loaded: prefsLoaded } = useBankPrefs();
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [formRef, fieldErrors] = useServerFieldErrors();
  const usage = useBankUsage();
  const duplicateOf = useSearchParams().get("from");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [textTaken, setTextTaken] = useState(false);
  // A duplicate starts from a copy of the question it was made from.
  const source = useQuery({
    queryKey: qbankKeys.detail(user.id, duplicateOf ?? ""),
    queryFn: ({ signal }) => getQuestion(duplicateOf ?? "", signal),
    enabled: !!duplicateOf,
    staleTime: 60_000,
  });
  const [conflict, setConflict] = useState<ParsedDuplicateConflict | null>(
    null,
  );
  const [custom, setCustom] = useState<Record<string, unknown>>({});
  const fieldDefs = useQuery({
    queryKey: qbankKeys.customFields(user.id),
    queryFn: () => listCustomFields(),
    staleTime: 5 * 60_000,
  });
  const customDefs = (fieldDefs.data ?? []).filter((d) => !d.archived_at);
  const filled = (v: unknown) =>
    v !== undefined &&
    v !== null &&
    (typeof v !== "string" || v.trim() !== "") &&
    (!Array.isArray(v) || v.length > 0);
  // A yes/no field always has a value: unticked means no.
  const valueOf = (d: (typeof customDefs)[number]) =>
    d.type === "boolean" ? (custom[d.key] ?? false) : custom[d.key];
  const missingCustom = customDefs.filter(
    (d) => d.required && !filled(valueOf(d)),
  );
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    if (k === "content") setTextTaken(false);
    // The API names the field it refused; editing that field retires its message.
    fieldErrors.clear(k);
  };

  const rubrics = useQuery({
    queryKey: rubricKeys.active(user.id),
    queryFn: ({ signal }) => listActiveRubrics(signal),
    staleTime: 5 * 60_000,
  });
  const topics = useQuery({
    queryKey: reusableBankKeys.topics(user.id),
    queryFn: ({ signal }) => listReusableBankTopics(signal),
    staleTime: 5 * 60_000,
  });

  const copied = useRef(false);
  useEffect(() => {
    const original = source.data;
    if (copied.current || !original) return;
    copied.current = true;
    setDraft({
      content: original.content,
      answer: original.expected_answer ?? "",
      rubricId: original.rubric_id ?? "",
      topicId: original.topic_id,
      levelId: original.level_id ?? "",
      difficulty: original.difficulty ?? "",
      type: original.question_type ?? "",
      labels: original.labels,
    });
    setCustom(original.custom_fields ?? {});
  }, [source.data]);

  // The account's defaults pre-fill the form once, as soon as they are known and only while the form is untouched.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !prefsLoaded || bank.isLoading) return;
    prefilled.current = true;
    const d = prefs.defaults;
    const known = (
      kind: Parameters<typeof bank.find>[0],
      key: string | null,
    ) => (key && bank.find(kind, key) ? key : "");
    setDraft((cur) => ({
      ...cur,
      difficulty: cur.difficulty || known("difficulty", d.difficulty),
      type: cur.type || known("question_type", d.question_type),
      // Without a saved default a new question starts at Junior, the system default level.
      levelId:
        cur.levelId ||
        known("seniority", d.level_id) ||
        // Levels are keyed by id, so Junior is found by its name.
        bank
          .list("seniority")
          .find((o) => o.name.trim().toLowerCase() === "junior")?.key ||
        "",
      topicId: cur.topicId ?? d.topic_id,
    }));
    if (d.label_ids.length > 0) {
      void cache
        .fetchQuery({
          queryKey: qbankKeys.labels(user.id),
          queryFn: () => listLabels(),
          staleTime: 5 * 60_000,
        })
        .then((all) =>
          setDraft((cur) =>
            cur.labels.length > 0
              ? cur
              : {
                  ...cur,
                  labels: all
                    .filter((l) => d.label_ids.includes(l.id) && !l.archived_at)
                    .map((l) => ({
                      id: l.id,
                      name: l.name,
                      slug: l.slug,
                      color: l.color,
                    })),
                },
          ),
        );
    }
  }, [prefsLoaded, bank, prefs.defaults, cache, user.id]);

  const required = prefs.required;
  const missing = missingRequired(required, {
    difficulty: draft.difficulty,
    question_type: draft.type,
    level_id: draft.levelId,
    topic_id: draft.topicId,
    labels: draft.labels.map((l) => l.id),
  });
  const isRequired = (f: RequirableField) => required.includes(f);

  const body = (allowSimilar: boolean) => ({
    content: draft.content.trim(),
    expected_answer: draft.answer.trim() || null,
    rubric_id: draft.rubricId || null,
    topic_id: draft.topicId,
    level_id: draft.levelId || null,
    difficulty: draft.difficulty || null,
    question_type: draft.type || null,
    tags: draft.labels.map((l) => l.slug),
    allow_similar: allowSimilar || undefined,
    custom_fields: Object.fromEntries(
      customDefs
        .map((d) => [d.key, valueOf(d)] as const)
        .filter(([, v]) => filled(v)),
    ),
  });

  const create = useMutation({
    mutationFn: (allowSimilar: boolean) => {
      fieldErrors.clear();
      return createReusableQuestion(body(allowSimilar));
    },
    onSuccess: () => {
      void invalidateQuestionBankCaches(cache, user.id, "items");
      setConflict(null);
      gooeyToast.success(t("created"));
      guard.replaceAfterSave(routes.recruiter.questionBank);
    },
    onError: (e) => {
      const parsed = extractDuplicateConflict(e);
      // A duplicate never offers "save anyway" for text that already exists: the text has to change.
      if (
        parsed &&
        duplicateOf &&
        parsed.code === "QUESTION_BANK_DUPLICATE_ACTIVE"
      )
        return setTextTaken(true);
      if (parsed) return setConflict(parsed);
      if (fieldErrors.capture(e, { name: createFieldName })) return;
      gooeyToast.error(errorMessage(e));
    },
  });

  const replace = useMutation({
    mutationFn: async () => {
      const existing = conflict?.details.existing;
      if (!existing) return null;
      const filledCustom = Object.fromEntries(
        customDefs
          .map((d) => [d.key, valueOf(d)] as const)
          .filter(([, v]) => filled(v)),
      );
      return patchQuestion(existing.id, {
        expected_updated_at: existing.updated_at,
        content: draft.content.trim(),
        expected_answer: draft.answer.trim() || null,
        rubric_id: draft.rubricId || null,
        topic_id: draft.topicId,
        level_id: draft.levelId || null,
        difficulty: draft.difficulty || null,
        question_type: draft.type || null,
        label_ids: draft.labels.map((l) => l.id),
        ...(Object.keys(filledCustom).length > 0
          ? { custom_fields: filledCustom }
          : {}),
      });
    },
    onSuccess: () => {
      void invalidateQuestionBankCaches(cache, user.id, "items");
      setConflict(null);
      gooeyToast.success(t("replaced"));
      guard.replaceAfterSave(routes.recruiter.questionBank);
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  // The long answer text is the costly part to lose; any typed field counts as unsaved work.
  const dirty =
    draft.content.trim() !== "" ||
    draft.answer.trim() !== "" ||
    draft.labels.length > 0;
  const guard = useUnsavedChangesGuard(
    dirty &&
      !create.isPending &&
      !create.isSuccess &&
      !replace.isPending &&
      !replace.isSuccess,
  );

  const words = wordCount(draft.answer);
  // A duplicate may not keep the text it was copied from; the API also refuses any other identical question.
  const sameAsOriginal =
    !!source.data && sameQuestionText(draft.content, source.data.content);
  const invalid =
    draft.content.trim() === "" ||
    sameAsOriginal ||
    textTaken ||
    missing.length > 0 ||
    missingCustom.length > 0;
  const full = usage.level === "full";
  const checks: [boolean, string][] = [
    [draft.content.trim() !== "", t("checkQuestion")],
    [draft.answer.trim() !== "", t("checkAnswer")],
    [!!draft.rubricId, t("checkRubric")],
    [!!draft.topicId, t("checkTopic")],
  ];
  // Fields the recruiter marked required (system or custom) get one summary line, so the checklist
  // cannot read "ready" while one of them is still empty.
  const hasRequired = required.length > 0 || customDefs.some((d) => d.required);
  if (hasRequired)
    checks.push([
      missing.length === 0 && missingCustom.length === 0,
      t("checkRequired"),
    ]);
  const doneCount = checks.filter(([ok]) => ok).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        back={{ href: routes.recruiter.questionBank, label: t("back") }}
        title={t("title")}
        description={t("description")}
      />
      <UsageBanner />
      {duplicateOf && source.data && (
        <p
          role="status"
          className="rounded-lg border border-brand-primary/30 bg-brand-primary/10 px-4 py-3 text-sm"
        >
          {t("duplicate.banner", { key: source.data.key })}
        </p>
      )}
      {duplicateOf && source.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("duplicate.loadFailed")}
        </p>
      )}
      <form
        ref={formRef}
        className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid && !full) create.mutate(false);
        }}
      >
        <MotionStagger className="min-w-0 space-y-6">
          <Section
            icon={FileQuestion}
            title={t("summary")}
            hint={t("summaryHint")}
          >
            <div className="space-y-1.5">
              <div className="flex justify-end">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {Array.from(draft.content).length}/1000
                </span>
              </div>
              <Textarea
                id="qb-new-content"
                aria-label={t("summary")}
                rows={5}
                maxLength={1000}
                value={draft.content}
                onChange={(e) => set("content", e.target.value)}
                placeholder={t("summaryPlaceholder")}
                aria-invalid={!!fieldErrors.errors.content}
                aria-describedby={
                  fieldErrors.errors.content
                    ? "qb-new-content-error"
                    : undefined
                }
                autoFocus
              />
              {fieldErrors.errors.content && (
                <FieldError id="qb-new-content-error">
                  {fieldErrors.errors.content}
                </FieldError>
              )}
              {!fieldErrors.errors.content && sameAsOriginal && (
                <FieldError id="qb-new-content-error">
                  {t("duplicate.sameText", { key: source.data?.key ?? "" })}
                </FieldError>
              )}
              {!fieldErrors.errors.content && textTaken && (
                <FieldError id="qb-new-content-taken">
                  {t("duplicate.exists")}
                </FieldError>
              )}
            </div>
          </Section>

          <Section
            icon={MessageSquareText}
            title={t("answer")}
            hint={t("draftHint")}
          >
            <div className="space-y-1.5">
              <div className="flex justify-end">
                <span
                  className={
                    words > 100
                      ? "text-xs text-destructive tabular-nums"
                      : "text-xs text-muted-foreground tabular-nums"
                  }
                >
                  {t("words", { n: words })}
                </span>
              </div>
              <Textarea
                id="qb-new-answer"
                aria-label={t("answer")}
                rows={4}
                maxLength={1000}
                value={draft.answer}
                onChange={(e) => set("answer", e.target.value)}
                aria-invalid={!!fieldErrors.errors.answer}
                aria-describedby={
                  fieldErrors.errors.answer ? "qb-new-answer-error" : undefined
                }
              />
              {fieldErrors.errors.answer && (
                <FieldError id="qb-new-answer-error">
                  {fieldErrors.errors.answer}
                </FieldError>
              )}
            </div>
          </Section>

          <Section
            icon={SlidersHorizontal}
            title={t("classify")}
            hint={t("classifyHint")}
          >
            <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label={t("topic")} required={isRequired("topic")}>
                  <TopicPicker
                    topics={topics.data ?? []}
                    mode="id"
                    value={draft.topicId}
                    onChange={(id) => set("topicId", id)}
                    placeholder={t("none")}
                  />
                </Field>
              </div>
              <Field label={t("level")} required={isRequired("level")}>
                <OptionSelect
                  label={t("level")}
                  value={draft.levelId}
                  options={bank.pickable("seniority", draft.levelId)}
                  nameOf={bank.nameOf}
                  none={t("none")}
                  onChange={(v) => set("levelId", v)}
                />
              </Field>
              <Field
                label={t("difficulty")}
                required={isRequired("difficulty")}
              >
                <OptionSelect
                  label={t("difficulty")}
                  value={draft.difficulty}
                  options={bank.pickable("difficulty", draft.difficulty)}
                  nameOf={bank.nameOf}
                  none={t("none")}
                  onChange={(v) => set("difficulty", v)}
                />
              </Field>
              <Field label={t("type")} required={isRequired("question_type")}>
                <OptionSelect
                  label={t("type")}
                  value={draft.type}
                  options={bank.pickable("question_type", draft.type)}
                  nameOf={bank.nameOf}
                  none={t("none")}
                  onChange={(v) => set("type", v)}
                />
              </Field>
              <Field label={t("scoringGuide")}>
                <Select
                  value={draft.rubricId || NONE}
                  onValueChange={(v) => set("rubricId", v === NONE ? "" : v)}
                >
                  <SelectTrigger
                    className="cursor-pointer"
                    aria-label={t("scoringGuide")}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("none")}</SelectItem>
                    {(rubrics.data ?? []).map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field label={t("labels")} required={isRequired("labels")}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {draft.labels.map((l) => (
                      <LabelChip
                        key={l.id}
                        name={l.name}
                        color={l.color}
                        onRemove={() =>
                          set(
                            "labels",
                            draft.labels.filter((x) => x.id !== l.id),
                          )
                        }
                      />
                    ))}
                    <LabelPicker
                      value={draft.labels}
                      onChange={async (ids) => {
                        const all = await cache.fetchQuery({
                          queryKey: qbankKeys.labels(user.id),
                          queryFn: () => listLabels(),
                          staleTime: 0,
                        });
                        set(
                          "labels",
                          all
                            .filter((l) => ids.includes(l.id))
                            .map((l) => ({
                              id: l.id,
                              name: l.name,
                              slug: l.slug,
                              color: l.color,
                            })),
                        );
                      }}
                    >
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1"
                      >
                        <Tag className="size-3.5" aria-hidden />
                        {t("addLabel")}
                      </Button>
                    </LabelPicker>
                  </div>
                </Field>
              </div>
              {customDefs.map((def) => (
                <Field
                  key={def.id}
                  label={def.name}
                  required={def.required}
                  error={fieldErrors.errors[`custom_fields.${def.key}`]}
                  errorId={`qb-new-custom-${def.key}-error`}
                >
                  <CustomFieldEditor
                    def={def}
                    value={custom[def.key]}
                    onSave={(v) => {
                      setCustom((c) => ({ ...c, [def.key]: v }));
                      fieldErrors.clear(`custom_fields.${def.key}`);
                    }}
                  />
                </Field>
              ))}
            </div>
          </Section>
        </MotionStagger>

        <aside className="lg:sticky lg:top-4">
          <MotionFade delay={0.08}>
            <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-primary/15 text-brand-primary-ink">
                  <ClipboardCheck className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">{t("readiness")}</h2>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t("progress", { done: doneCount, total: checks.length })}
                  </p>
                </div>
              </div>
              <div
                role="progressbar"
                aria-label={t("readiness")}
                aria-valuemin={0}
                aria-valuemax={checks.length}
                aria-valuenow={doneCount}
                className="h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-brand-primary transition-[width] duration-200"
                  style={{ width: `${(doneCount / checks.length) * 100}%` }}
                />
              </div>
              <ul className="space-y-2 text-sm">
                {checks.map(([ok, text]) => (
                  <li
                    key={text}
                    className={
                      ok
                        ? "flex items-center gap-2 text-emerald-700 dark:text-emerald-300"
                        : "flex items-center gap-2 text-muted-foreground"
                    }
                  >
                    {ok ? (
                      <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                    ) : (
                      <Circle className="size-4 shrink-0" aria-hidden />
                    )}
                    {text}
                  </li>
                ))}
              </ul>
              <div className="space-y-2 border-t pt-4">
                <Button
                  type="submit"
                  size="lg"
                  className="w-full cursor-pointer bg-brand-primary text-brand-primary-foreground shadow-sm hover:bg-brand-primary/90"
                  disabled={invalid || full || create.isPending}
                >
                  {draft.answer.trim() && draft.rubricId
                    ? t("createReady")
                    : t("createDraft")}
                </Button>
                <Button
                  asChild
                  variant="ghost"
                  className="w-full cursor-pointer"
                >
                  <Link href={routes.recruiter.questionBank}>
                    {t("cancel")}
                  </Link>
                </Button>
              </div>
              {full && <p className="text-sm text-destructive">{t("full")}</p>}
              {(missing.length > 0 || missingCustom.length > 0) &&
                draft.content.trim() !== "" && (
                  <p
                    role="status"
                    className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200"
                  >
                    {t("missingRequired", {
                      fields: [
                        ...missing.map((f) => t(`requiredFields.${f}`)),
                        ...missingCustom.map((d) => d.name),
                      ].join(", "),
                    })}
                  </p>
                )}
            </section>
          </MotionFade>
        </aside>
      </form>

      <Dialog
        open={guard.leaving}
        onOpenChange={(open) => {
          if (!open) guard.stay();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{tLeave("title")}</DialogTitle>
            <DialogDescription>{tLeave("description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-11 cursor-pointer"
              onClick={guard.stay}
            >
              {tLeave("stay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="h-11 cursor-pointer"
              onClick={guard.leave}
            >
              {tLeave("leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DuplicateConflictDialog
        conflict={conflict}
        draftContent={draft.content}
        draftAnswer={draft.answer}
        draftTags={draft.labels.map((l) => l.slug)}
        busy={create.isPending || replace.isPending}
        onClose={() => setConflict(null)}
        onReplaceExisting={() => replace.mutate()}
        onSaveAnyway={() => create.mutate(true)}
      />
    </div>
  );
}

// One titled part of the form, with a coloured icon chip so the parts can be told apart at a glance.
function Section({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <MotionStaggerItem>
      <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-primary/15 text-brand-primary-ink">
            <Icon className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg leading-8 font-semibold">{title}</h2>
            {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          </div>
        </div>
        {children}
      </section>
    </MotionStaggerItem>
  );
}

function Field({
  label,
  required,
  error,
  errorId,
  children,
}: {
  label: string;
  required?: boolean;
  // A server message for this field, shown under it.
  error?: string;
  errorId?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("qbank.create");
  return (
    <div className="space-y-1.5">
      <Label className="gap-1">
        {label}
        {required && (
          <span
            className="text-destructive"
            title={t("required")}
            aria-label={t("required")}
          >
            *
          </span>
        )}
      </Label>
      {children}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

function OptionSelect({
  label,
  value,
  options,
  nameOf,
  none,
  onChange,
}: {
  label: string;
  value: string;
  options: BankOption[];
  nameOf: (o: BankOption) => string;
  none: string;
  onChange: (v: string) => void;
}) {
  return (
    <Select
      value={value || NONE}
      onValueChange={(v) => onChange(v === NONE ? "" : v)}
    >
      <SelectTrigger className="cursor-pointer" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{none}</SelectItem>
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
