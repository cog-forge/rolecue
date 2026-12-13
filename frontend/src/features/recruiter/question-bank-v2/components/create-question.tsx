"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { CheckCircle2, Circle, Tag } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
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
  updateReusableQuestion,
  type ParsedDuplicateConflict,
} from "@/features/recruiter/reusable-bank/api/reusable-bank";
import { DuplicateConflictDialog } from "@/features/recruiter/reusable-bank/components/duplicate-conflict-dialog";
import { TopicPicker } from "@/features/recruiter/reusable-bank/components/topic-picker";
import { listActiveRubrics, rubricKeys } from "@/features/rubrics/api/rubrics";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { listLabels, qbankKeys } from "../api/qbank2";
import type { BankOption, LabelRef, RequirableField } from "../api/types";
import { useBankOptions, useBankPrefs } from "../hooks/use-bank-options";
import { dotStyle } from "../utils/colors";
import { missingRequired } from "../utils/options";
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

export function CreateQuestion() {
  const t = useTranslations("qbank.create");
  const bank = useBankOptions();
  const { prefs, loaded: prefsLoaded } = useBankPrefs();
  const user = useSessionUser();
  const cache = useQueryClient();
  const router = useRouter();
  const errorMessage = useApiErrorMessage();
  const usage = useBankUsage();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [conflict, setConflict] = useState<ParsedDuplicateConflict | null>(
    null,
  );
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const rubrics = useQuery({
    queryKey: rubricKeys.all(user.id),
    queryFn: ({ signal }) => listActiveRubrics(signal),
  });
  const topics = useQuery({
    queryKey: reusableBankKeys.topics(user.id),
    queryFn: ({ signal }) => listReusableBankTopics(signal),
  });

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
      levelId: cur.levelId || known("seniority", d.level_id),
      topicId: cur.topicId ?? d.topic_id,
    }));
    if (d.label_ids.length > 0) {
      void cache
        .fetchQuery({
          queryKey: qbankKeys.labels(user.id),
          queryFn: () => listLabels(),
          staleTime: 60_000,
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
  });

  const create = useMutation({
    mutationFn: (allowSimilar: boolean) =>
      createReusableQuestion(body(allowSimilar)),
    onSuccess: (q) => {
      void cache.invalidateQueries({ queryKey: qbankKeys.all(user.id) });
      void cache.invalidateQueries({ queryKey: reusableBankKeys.all(user.id) });
      setConflict(null);
      gooeyToast.success(t("created"));
      router.push(`/recruiter/question-bank?peek=${encodeURIComponent(q.id)}`);
    },
    onError: (e) => {
      const parsed = extractDuplicateConflict(e);
      if (parsed) return setConflict(parsed);
      gooeyToast.error(errorMessage(e));
    },
  });

  const replace = useMutation({
    mutationFn: async () => {
      const existing = conflict?.details.existing;
      if (!existing) return;
      await updateReusableQuestion(existing.id, {
        expected_updated_at: existing.updated_at,
        content: draft.content.trim(),
        expected_answer: draft.answer.trim() || null,
      });
    },
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: qbankKeys.all(user.id) });
      setConflict(null);
      router.push("/recruiter/question-bank");
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const words = wordCount(draft.answer);
  const invalid =
    draft.content.trim() === "" || words > 100 || missing.length > 0;
  const full = usage.level === "full";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        back={{ href: "/recruiter/question-bank", label: t("back") }}
        title={t("title")}
        description={t("description")}
      />
      <UsageBanner />
      <form
        className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid && !full) create.mutate(false);
        }}
      >
        <section className="space-y-5 rounded-2xl border bg-card p-5 shadow-sm">
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between">
              <Label
                htmlFor="qb-new-content"
                className="text-base font-semibold"
              >
                {t("summary")}
              </Label>
              <span className="text-xs text-muted-foreground tabular-nums">
                {Array.from(draft.content).length}/1000
              </span>
            </div>
            <Textarea
              id="qb-new-content"
              rows={5}
              maxLength={1000}
              value={draft.content}
              onChange={(e) => set("content", e.target.value)}
              placeholder={t("summaryPlaceholder")}
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="qb-new-answer">{t("answer")}</Label>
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
              rows={4}
              maxLength={1000}
              value={draft.answer}
              onChange={(e) => set("answer", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("draftHint")}</p>
          </div>
        </section>
        <aside className="space-y-4 lg:sticky lg:top-4">
          <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm">
            <h2 className="text-sm font-semibold">{t("classify")}</h2>

            <div className="grid gap-4">
              <Field label={t("scoringGuide")}>
                <Select
                  value={draft.rubricId || NONE}
                  onValueChange={(v) => set("rubricId", v === NONE ? "" : v)}
                >
                  <SelectTrigger aria-label={t("scoringGuide")}>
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
              <Field label={t("topic")} required={isRequired("topic")}>
                <TopicPicker
                  topics={topics.data ?? []}
                  mode="id"
                  value={draft.topicId}
                  onChange={(id) => set("topicId", id)}
                  placeholder={t("none")}
                />
              </Field>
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
          </section>
          <section className="space-y-3 rounded-2xl border bg-card p-5 shadow-sm">
            <h2 className="text-sm font-semibold">{t("readiness")}</h2>
            <ul className="space-y-1.5 text-sm">
              {[
                [draft.content.trim() !== "", t("checkQuestion")],
                [draft.answer.trim() !== "" && words <= 100, t("checkAnswer")],
                [!!draft.rubricId, t("checkRubric")],
                [!!draft.topicId, t("checkTopic")],
              ].map(([ok, text]) => (
                <li
                  key={String(text)}
                  className={
                    ok
                      ? "flex items-center gap-2 text-emerald-700 dark:text-emerald-300"
                      : "flex items-center gap-2 text-muted-foreground"
                  }
                >
                  {ok ? (
                    <CheckCircle2 className="size-4" aria-hidden />
                  ) : (
                    <Circle className="size-4" aria-hidden />
                  )}
                  {String(text)}
                </li>
              ))}
            </ul>
            <Button
              type="submit"
              size="lg"
              className="w-full bg-brand-primary text-brand-primary-foreground shadow-sm hover:bg-brand-primary/90"
              disabled={invalid || full || create.isPending}
            >
              {draft.answer.trim() && draft.rubricId
                ? t("createReady")
                : t("createDraft")}
            </Button>
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => router.push("/recruiter/question-bank")}
              >
                {t("cancel")}
              </Button>
            </div>
            {full && <p className="text-sm text-destructive">{t("full")}</p>}
            {missing.length > 0 && draft.content.trim() !== "" && (
              <p
                role="status"
                className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200"
              >
                {t("missingRequired", {
                  fields: missing
                    .map((f) => t(`requiredFields.${f}`))
                    .join(", "),
                })}
              </p>
            )}
          </section>
        </aside>
      </form>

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

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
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
