"use client";
import { ErrorState } from "@/components/ui/error-state";
import { levelLabel } from "@/features/recruiter/job-postings/utils/levels";

import Link from "next/link";
import { useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MetricCoverage } from "@/components/feedback/metric-coverage";
import { routes } from "@/config/routes";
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
  const tp = useTranslations("recruiter.postings");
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
  const blocked =
    pending ||
    !posting ||
    !weights.isSuccess ||
    !weights.data.editable ||
    coverageBlocks(weights.data.coverage) ||
    questionCount === 0;
  const summary: [string, string][] = posting
    ? [
        [t("posting"), posting.title],
        [t("seniority"), levelLabel(tp, posting.seniority_level)],
        [t("bank"), t("questionCount", { count: questionCount })],
        [
          t("interviewer"),
          `${posting.required_avatar?.name ?? t("notSelected")} · ${posting.required_voice?.name ?? t("notSelected")}`,
        ],
      ]
    : [];
  if (confirmShort)
    return (
      <ConfirmDialog
        open
        tone="warning"
        title={t("short.title")}
        description={t("short.body", {
          count: questionCount,
          target: targetCount ?? 0,
        })}
        cancelLabel={t("short.back")}
        confirmLabel={t("short.continue")}
        onCancel={() => setConfirmShort(false)}
        onConfirm={() => {
          setConfirmShort(false);
          onConfirm();
        }}
      />
    );
  return (
    <ConfirmDialog
      open
      tone="primary"
      icon={ClipboardCheck}
      title={t("title")}
      description={t("description")}
      cancelLabel={tCommon("actions.cancel")}
      confirmLabel={
        pending ? t("submitting") : rejected ? t("resubmit") : t("submit")
      }
      pending={pending}
      confirmDisabled={blocked}
      error={error}
      onCancel={onCancel}
      onConfirm={() => (short ? setConfirmShort(true) : onConfirm())}
      body={
        <div className="space-y-3 text-sm">
          {posting ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border bg-muted/30 p-3.5">
              {summary.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 font-medium [overflow-wrap:anywhere]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p role="alert">{t("unavailable")}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {weights.isPending ? (
              <p role="status" className="text-muted-foreground">
                {t("loadingCriteria")}
              </p>
            ) : weights.isError ? (
              <ErrorState
                variant="compact"
                description={t("criteriaError")}
                onRetry={() => void weights.refetch()}
                retryLabel={t("retryCriteria")}
              ></ErrorState>
            ) : (
              <p className="text-muted-foreground">
                {weights.data.using_defaults
                  ? t("defaultCriteria")
                  : t("customCriteria")}
              </p>
            )}
            <Button asChild variant="outline" size="sm">
              <Link
                href={routes.recruiter.jobPostingEvaluation(postingId)}
                aria-disabled={pending || undefined}
                onClick={(event) => {
                  if (pending) event.preventDefault();
                }}
              >
                {t("editCriteria")}
              </Link>
            </Button>
          </div>
          {weights.isSuccess && !weights.data.editable && (
            <p role="alert">{t("alreadyReviewed")}</p>
          )}
          {weights.isSuccess && (
            <MetricCoverage
              coverage={weights.data.coverage}
              audience="recruiter"
            />
          )}
        </div>
      }
    >
    </ConfirmDialog>
  );
}
