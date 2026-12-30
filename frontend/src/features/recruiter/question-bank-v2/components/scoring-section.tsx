"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  CheckCircle2,
  Circle,
  Copy,
  Lock,
  Pencil,
  Plus,
  Scale,
  X,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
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

export type ScoringLevel = { score: string; text: string };

/**
 * Splits a rubric criterion's `scoring_guide` into structured `(score, text)` rows when it follows
 * the `N = ...;` (or newline-separated `N = ...`) pattern. Returns `null` for free-form text so
 * callers render the original text verbatim without losing anything.
 */
export function parseScoringLevels(guide: string): ScoringLevel[] | null {
  const trimmed = guide.trim();
  if (!trimmed) return null;
  // Split only at `;` or newline boundaries immediately followed by `<digits> = `, so semicolons
  // inside a level's description remain intact.
  const parts = trimmed.split(/(?:;\s*|\r?\n+)(?=\d+\s*=\s*)/);
  if (parts.length < 2) return null;
  const levels: ScoringLevel[] = [];
  for (const part of parts) {
    const match = part.trim().match(/^(\d+)\s*=\s*([\s\S]+)$/);
    if (!match) return null;
    const text = match[2].replace(/;\s*$/, "").trim();
    if (!text) return null;
    levels.push({ score: match[1], text });
  }
  return levels;
}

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
      className="space-y-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4"
      aria-labelledby="qb-scoring-h"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-7 place-items-center rounded-lg bg-brand-primary/15 text-brand-primary-ink">
          <Scale className="size-4" aria-hidden />
        </span>
        <h3 id="qb-scoring-h" className="text-lg font-bold">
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
          <CriteriaList guide={g} />
          {others > 0 && !g.locked && g.can_manage && (
            <p className="rounded-lg bg-tone-sun-soft p-2 text-xs text-tone-sun">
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
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          {editable && (
            <Button
              size="sm"
              variant="outline"
              className="cursor-pointer gap-1.5 border-transparent bg-brand-secondary font-semibold text-brand-secondary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground"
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
              className="cursor-pointer gap-1.5 border-transparent bg-brand-secondary font-semibold text-brand-secondary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground"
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
              className="cursor-pointer gap-1.5 text-tone-rose hover:bg-tone-rose-soft hover:text-tone-rose"
              onClick={() => onAssign(null)}
            >
              <X className="size-3.5" aria-hidden />
              {t("detach")}
            </Button>
          )}
          {g?.locked && (
            <Badge
              variant="outline"
              className="ml-auto gap-1 border-tone-sun/25 text-tone-sun"
            >
              <Lock className="size-3" aria-hidden />
              {t("locked", { count: g.reference_count ?? 0 })}
            </Badge>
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
          ? "bg-tone-mint-soft text-tone-mint"
          : "bg-tone-sun-soft text-tone-sun",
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
    <Accordion type="single" collapsible className="rounded-lg border">
      {criteria.map((c, i) => {
        const levels = parseScoringLevels(c.scoring_guide);
        return (
          <AccordionItem key={c.id ?? i} value={c.id ?? String(i)}>
            <AccordionTrigger className="items-center gap-2 rounded-none px-3 py-2.5 hover:bg-muted/50 hover:no-underline">
              <span className="w-5 shrink-0 text-xs text-muted-foreground tabular-nums">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 text-left font-medium">
                {c.name}
              </span>
              <span className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                {t("pointsShort", { count: c.max_points })}
              </span>
            </AccordionTrigger>
            <AccordionContent className="px-3 pt-1 pb-3 pl-10">
              {c.metric_name && (
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  {c.metric_name}
                </p>
              )}
              {levels ? (
                <ul className="space-y-1.5">
                  {levels.map((level, idx) => (
                    <li
                      key={`${level.score}-${idx}`}
                      className="flex items-start gap-2.5 text-sm text-muted-foreground"
                    >
                      <span className="mt-0.5 inline-flex min-w-6 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold text-foreground tabular-nums">
                        {level.score}
                      </span>
                      <span className="min-w-0 flex-1 leading-relaxed">
                        {level.text}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                  {c.scoring_guide}
                </p>
              )}
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}
