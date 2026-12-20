"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  CheckCircle2,
  ChevronDown,
  Circle,
  Copy,
  Lock,
  Pencil,
  Plus,
  Scale,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getRubric, rubricKeys } from "@/features/rubrics/api/rubrics";
import type { Rubric } from "@/features/rubrics/schemas/rubric-schema";
import { cn } from "@/lib/utils";
import { qbankKeys, searchQuestions } from "../api/qbank2";
import type { WorkItem } from "../api/types";
import { ScoringGuideEditor, type EditorTarget } from "./scoring-guide-editor";

// What a question is graded on: the guide it points at, readable and editable in place. A question is only
// ready for a posting with a reference answer and a guide, so both are shown as a checklist.
export function ScoringSection({
  item,
  disabled,
  onAssign,
}: {
  item: WorkItem;
  disabled: boolean;
  onAssign: (rubricId: string | null) => void;
}) {
  const t = useTranslations("qbank.scoring");
  const user = useSessionUser();
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const rubricId = item.rubric_needs_update ? null : item.rubric_id;

  const guide = useQuery({
    queryKey: rubricKeys.detail(user.id, rubricId ?? ""),
    queryFn: ({ signal }) => getRubric(rubricId!, signal),
    enabled: !!rubricId,
  });
  // Other bank questions that share this guide: editing it changes how all of them are graded.
  const shared = useQuery({
    queryKey: qbankKeys.sharedByRubric(user.id, rubricId ?? ""),
    queryFn: ({ signal }) =>
      searchQuestions(
        {
          filter: { field: "scoring_guide", op: "in", values: [rubricId!] },
          page: { limit: 1 },
        },
        signal,
      ),
    enabled: !!rubricId,
  });
  const others = Math.max(0, (shared.data?.total ?? 0) - 1);

  const g = guide.data;
  const editable = !!g && g.can_manage && !g.locked && !disabled;
  const hasAnswer = !!item.expected_answer?.trim();

  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-4"
      aria-labelledby="qb-scoring-h"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-7 place-items-center rounded-lg bg-brand-primary/15 text-brand-primary-ink">
          <Scale className="size-4" aria-hidden />
        </span>
        <h3 id="qb-scoring-h" className="text-base font-semibold">
          {t("title")}
        </h3>
        <ul className="ml-auto flex flex-wrap gap-1.5 text-xs">
          <Check ok={hasAnswer} label={t("checkAnswer")} />
          <Check ok={!!rubricId} label={t("checkGuide")} />
        </ul>
      </div>

      {rubricId && guide.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : g ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{g.name}</span>
            <Badge variant="outline">
              {g.scope === "system" ? t("system") : t("yours")}
            </Badge>
            <Badge variant="outline" className="tabular-nums">
              {t("points", { count: g.max_points })}
            </Badge>
            {g.locked && (
              <Badge
                variant="outline"
                className="gap-1 border-amber-500/40 text-amber-700 dark:text-amber-300"
              >
                <Lock className="size-3" aria-hidden />
                {t("locked", { count: g.reference_count ?? 0 })}
              </Badge>
            )}
          </div>
          {g.description && (
            <p className="text-sm text-muted-foreground">{g.description}</p>
          )}
          <CriteriaList guide={g} />
          {others > 0 && !g.locked && g.can_manage && (
            <p className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-200">
              {t("sharedWarning", { count: others })}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {rubricId && guide.isError ? t("loadFailed") : t("empty")}
        </p>
      )}

      {!disabled && (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {editable && (
            <Button
              size="sm"
              variant="outline"
              className="cursor-pointer gap-1.5 border-brand-primary/50 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground"
              onClick={() => setEditor({ mode: "edit", id: g.id })}
            >
              <Pencil className="size-3.5" aria-hidden />
              {t("edit")}
            </Button>
          )}
          {g && !editable && (
            <Button
              size="sm"
              variant="outline"
              className="cursor-pointer gap-1.5 border-brand-primary/50 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground"
              onClick={() => setEditor({ mode: "copy", id: g.id })}
              title={g.locked ? t("copyWhyLocked") : t("copyWhySystem")}
            >
              <Copy className="size-3.5" aria-hidden />
              {t("customise")}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="cursor-pointer gap-1.5"
            onClick={() => setEditor({ mode: "new" })}
          >
            <Plus className="size-3.5" aria-hidden />
            {t("create")}
          </Button>
          {rubricId && (
            <Button
              size="sm"
              variant="ghost"
              className="cursor-pointer gap-1.5 text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-300"
              onClick={() => onAssign(null)}
            >
              <X className="size-3.5" aria-hidden />
              {t("detach")}
            </Button>
          )}
        </div>
      )}

      <ScoringGuideEditor
        target={editor}
        defaultQuestionType={item.question_type ?? undefined}
        onClose={() => setEditor(null)}
        onSaved={(saved) => {
          setEditor(null);
          // A new guide or a copy is attached to this question; an edit keeps the same guide.
          if (saved.id !== rubricId) onAssign(saved.id);
        }}
      />
    </section>
  );
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  const Icon = ok ? CheckCircle2 : Circle;
  return (
    <li
      className={cn(
        "flex items-center gap-1 rounded-full px-2 py-0.5",
        ok
          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "bg-amber-500/10 text-amber-700 dark:text-amber-300",
      )}
    >
      <Icon className="size-3" aria-hidden />
      {label}
    </li>
  );
}

function CriteriaList({ guide }: { guide: Rubric }) {
  const t = useTranslations("qbank.scoring");
  const criteria = guide.criteria ?? [];
  return (
    <ol className="divide-y rounded-lg border">
      {criteria.map((c, i) => (
        <li key={c.id ?? i}>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50">
              <span className="w-5 text-xs text-muted-foreground tabular-nums">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">
                {c.name}
              </span>
              {c.metric_name && (
                <Badge variant="outline" className="hidden sm:inline-flex">
                  {c.metric_name}
                </Badge>
              )}
              <span className="text-xs font-semibold tabular-nums">
                {t("pointsShort", { count: c.max_points })}
              </span>
              <ChevronDown
                className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <p className="px-3 pt-1 pb-3 text-sm whitespace-pre-wrap text-muted-foreground">
              {c.scoring_guide}
            </p>
          </details>
        </li>
      ))}
    </ol>
  );
}
