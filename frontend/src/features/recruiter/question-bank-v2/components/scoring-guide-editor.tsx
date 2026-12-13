"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { evaluationKeys } from "@/features/recruiter/evaluation/api/evaluation";
import { RubricForm } from "@/features/rubrics/components/rubric-form";
import {
  getRubric,
  getRubricMetrics,
  rubricKeys,
  writeRubric,
} from "@/features/rubrics/api/rubrics";
import type {
  Rubric,
  RubricValues,
} from "@/features/rubrics/schemas/rubric-schema";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { readApiError } from "@/lib/i18n/api-errors";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";

export type EditorTarget =
  | { mode: "new" }
  | { mode: "edit"; id: string }
  // A copy is only created when the form is saved, so cancelling leaves nothing behind.
  | { mode: "copy"; id: string };

// Creates or edits a scoring guide without leaving the question. Editing a guide that other questions use is
// refused by the server (it is locked), so the section offers "customise a copy" instead, which is mode "copy".
export function ScoringGuideEditor({
  target,
  defaultQuestionType,
  onSaved,
  onClose,
}: {
  target: EditorTarget | null;
  defaultQuestionType?: string;
  onSaved: (rubric: Rubric) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto sm:max-w-5xl">
        {target && (
          <EditorBody
            target={target}
            defaultQuestionType={defaultQuestionType}
            onSaved={onSaved}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditorBody({
  target,
  defaultQuestionType,
  onSaved,
  onClose,
}: {
  target: EditorTarget;
  defaultQuestionType?: string;
  onSaved: (rubric: Rubric) => void;
  onClose: () => void;
}) {
  const t = useTranslations("qbank.scoring");
  const user = useSessionUser();
  const cache = useQueryClient();
  const message = useApiErrorMessage();
  const key = rubricKeys.all(user.id);
  const sourceId = target.mode === "new" ? null : target.id;

  const detail = useQuery({
    queryKey: rubricKeys.detail(user.id, sourceId ?? ""),
    queryFn: ({ signal }) => getRubric(sourceId!, signal),
    enabled: sourceId !== null,
    staleTime: 0,
  });
  const metrics = useQuery({
    queryKey: evaluationKeys.metrics(user.id),
    queryFn: ({ signal }) => getRubricMetrics(signal),
    staleTime: 10 * 60_000,
  });

  const [revision, setRevision] = useState(0);
  const [reapplyToken, setReapplyToken] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: ({
      values,
      updatedAt,
    }: {
      values: RubricValues;
      updatedAt?: string;
    }) => {
      if (target.mode === "edit") {
        return writeRubric({
          id: target.id,
          body: { ...values, updated_at: reapplyToken ?? updatedAt ?? "" },
        });
      }
      // A new guide, or a copy: criteria start fresh, so none carries an id from the source.
      return writeRubric({
        body: {
          ...values,
          criteria: values.criteria.map((c) => ({ ...c, id: undefined })),
        },
      });
    },
    onSuccess: (rubric) => {
      void cache.invalidateQueries({ queryKey: key });
      onSaved(rubric);
    },
  });
  const recover = useMutation<Rubric, Error, "reload" | "reapply">({
    mutationFn: () => getRubric(sourceId!),
    onSuccess: (latest, mode) => {
      if (mode === "reload") {
        cache.setQueryData(rubricKeys.detail(user.id, sourceId ?? ""), latest);
        setReapplyToken(null);
        setRevision((r) => r + 1);
      } else {
        setReapplyToken(latest.updated_at);
      }
      save.reset();
    },
  });

  const loading = (sourceId !== null && detail.isLoading) || metrics.isLoading;
  const failed = detail.error || metrics.error;
  const source = detail.data;
  const rubric: Rubric | null =
    target.mode === "new" || !source
      ? null
      : target.mode === "copy"
        ? {
            ...source,
            name: t("copyName", { name: source.name }).slice(0, 120),
            scope: "recruiter",
            is_own: true,
            can_manage: true,
            locked: false,
            reference_count: 0,
            criteria: source.criteria?.map((c) => ({ ...c, id: undefined })),
          }
        : source;

  return (
    <>
      <DialogTitle className="sr-only">
        {target.mode === "edit" ? t("editorEdit") : t("editorNew")}
      </DialogTitle>
      {loading ? (
        <Skeleton className="h-96 w-full" />
      ) : failed ? (
        <ErrorState
          description={message(failed)}
          onRetry={() => {
            void detail.refetch();
            void metrics.refetch();
          }}
          retryLabel={t("retry")}
        />
      ) : (
        (target.mode === "new" || rubric) && (
          <RubricForm
            key={`${sourceId}-${revision}`}
            rubric={rubric}
            metrics={metrics.data ?? []}
            defaultQuestionType={defaultQuestionType}
            pending={save.isPending || recover.isPending}
            error={
              save.error || recover.error
                ? message(save.error || recover.error)
                : null
            }
            conflict={readApiError(save.error).code === "RUBRIC_STALE"}
            onSave={(values, updatedAt) => save.mutate({ values, updatedAt })}
            onClose={onClose}
            onReload={() => recover.mutate("reload")}
            onReapply={() => recover.mutate("reapply")}
          />
        )
      )}
    </>
  );
}
