"use client";

import { useState } from "react";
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
import { getFieldOptions, listLabels, qbankKeys } from "../api/qbank2";
import type { LabelRef } from "../api/types";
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
  const tDiff = useTranslations("qbank.difficulty");
  const tType = useTranslations("qbank.questionType");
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
  const levels = useQuery({
    queryKey: qbankKeys.options(user.id, "level", {}, ""),
    queryFn: ({ signal }) => getFieldOptions("level", {}, "", signal),
    staleTime: 300_000,
  });

  const body = (allowSimilar: boolean) => ({
    content: draft.content.trim(),
    expected_answer: draft.answer.trim() || null,
    rubric_id: draft.rubricId || null,
    topic_id: draft.topicId,
    level_id: draft.levelId || null,
    difficulty: (draft.difficulty || null) as "easy" | "medium" | "hard" | null,
    question_type: (draft.type || null) as never,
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
  const invalid = draft.content.trim() === "" || words > 100;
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
                  <SelectTrigger>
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
              <Field label={t("topic")}>
                <TopicPicker
                  topics={topics.data ?? []}
                  mode="id"
                  value={draft.topicId}
                  onChange={(id) => set("topicId", id)}
                  placeholder={t("none")}
                />
              </Field>
              <Field label={t("level")}>
                <Select
                  value={draft.levelId || NONE}
                  onValueChange={(v) => set("levelId", v === NONE ? "" : v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("none")}</SelectItem>
                    {(levels.data ?? []).map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("difficulty")}>
                <Select
                  value={draft.difficulty || NONE}
                  onValueChange={(v) => set("difficulty", v === NONE ? "" : v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("none")}</SelectItem>
                    {(["easy", "medium", "hard"] as const).map((d) => (
                      <SelectItem key={d} value={d}>
                        {tDiff(d)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("type")}>
                <Select
                  value={draft.type || NONE}
                  onValueChange={(v) => set("type", v === NONE ? "" : v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("none")}</SelectItem>
                    {(
                      [
                        "conceptual",
                        "practical",
                        "debugging",
                        "problem_solving",
                        "system_design",
                        "behavioral",
                      ] as const
                    ).map((d) => (
                      <SelectItem key={d} value={d}>
                        {tType(d)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("labels")}>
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
              className="w-full bg-violet-600 text-white shadow-sm hover:bg-violet-500"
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
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
