"use client";
import { ErrorState } from "@/components/ui/error-state";

import { useState } from "react";
import { ClipboardCheck, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MetricCoverage } from "@/components/feedback/metric-coverage";
import { coverageBlocks } from "@/lib/api/coverage-schema";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  evaluationKeys,
  getWeights,
} from "@/features/recruiter/evaluation/api/evaluation";
import type { JobPosting } from "@/features/recruiter/job-postings/schemas/job-posting-schema";

export function ReviewSubmissionDialog({
  postingId,
  posting,
  questionCount,
  targetCount = null,
  rejected,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  postingId: string;
  posting: JobPosting | null;
  questionCount: number;
  /** The posting's question target. Fewer questions than this asks for a second confirmation. */
  targetCount?: number | null;
  rejected: boolean;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("recruiter.questionBank.review");
  const tCommon = useTranslations("common");
  const user = useSessionUser();
  const weights = useQuery({
    queryKey: evaluationKeys.weights(user.id, postingId),
    queryFn: ({ signal }) => getWeights(postingId, signal),
    refetchOnMount: "always",
    retry: false,
  });
  const [confirmShort, setConfirmShort] = useState(false);
  const short = targetCount != null && questionCount < targetCount;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onCancel();
      }}
    >
      <DialogContent className="gap-5 p-6 sm:max-w-md">
        <DialogHeader className="items-center gap-3 text-center">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-brand-primary/15 text-brand-primary">
            <ClipboardCheck className="size-6" aria-hidden />
          </span>
          <DialogTitle className="text-lg font-semibold">
            {t("title")}
          </DialogTitle>
          <DialogDescription>
            {posting
              ? `${posting.title} · ${t("questionCount", { count: questionCount })}`
              : t("unavailable")}
          </DialogDescription>
        </DialogHeader>
        {weights.isPending && (
          <p
            role="status"
            className="text-center text-sm text-muted-foreground"
          >
            {t("loadingCriteria")}
          </p>
        )}
        {weights.isError && (
          <ErrorState
            variant="compact"
            description={t("criteriaError")}
            onRetry={() => void weights.refetch()}
            retryLabel={t("retryCriteria")}
          />
        )}
        {weights.isSuccess && !weights.data.editable && (
          <p role="alert" className="text-center text-sm text-destructive">
            {t("alreadyReviewed")}
          </p>
        )}
        {weights.isSuccess && coverageBlocks(weights.data.coverage) && (
          <MetricCoverage
            coverage={weights.data.coverage}
            audience="recruiter"
          />
        )}
        {error && (
          <p role="alert" className="text-center text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="sm:justify-center">
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {tCommon("actions.cancel")}
          </Button>
          <Button
            disabled={
              pending ||
              !posting ||
              !weights.isSuccess ||
              !weights.data.editable ||
              coverageBlocks(weights.data.coverage) ||
              questionCount === 0
            }
            onClick={() => (short ? setConfirmShort(true) : onConfirm())}
          >
            {pending ? t("submitting") : rejected ? t("resubmit") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
      {confirmShort && (
        <Dialog open onOpenChange={(open) => !open && setConfirmShort(false)}>
          <DialogContent className="gap-5 p-6 sm:max-w-md">
            <DialogHeader className="items-center gap-3 text-center">
              <span className="grid size-12 place-items-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <TriangleAlert className="size-6" aria-hidden />
              </span>
              <DialogTitle className="text-lg font-semibold">
                {t("short.title")}
              </DialogTitle>
              <DialogDescription>
                {t("short.body", {
                  count: questionCount,
                  target: targetCount ?? 0,
                })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-center">
              <Button variant="outline" onClick={() => setConfirmShort(false)}>
                {t("short.back")}
              </Button>
              <Button
                onClick={() => {
                  setConfirmShort(false);
                  onConfirm();
                }}
              >
                {t("short.continue")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
}
