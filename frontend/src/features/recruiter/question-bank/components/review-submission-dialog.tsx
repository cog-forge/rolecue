"use client";
import { ErrorState } from "@/components/ui/error-state";
import { levelLabel } from "@/features/recruiter/job-postings/utils/levels";

import Link from "next/link";
import { useId, useState } from "react";
import { ClipboardCheck, ExternalLink } from "lucide-react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  // Asked for on every submission: the callers mount this dialog anew each time it opens. The second
  // confirmation below keeps the answer.
  const [agreed, setAgreed] = useState(false);
  const agreeId = useId();
  const short = targetCount != null && questionCount < targetCount;
  const blocked =
    pending ||
    !agreed ||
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
      contentClassName="sm:max-w-xl"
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
          {/* On a short screen the details scroll, so the agreement and the buttons stay in view. */}
          <div className="-mx-1 max-h-[max(9rem,calc(100dvh-31rem))] space-y-3 overflow-y-auto px-1 pb-1">
            {posting ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl bg-muted p-3.5">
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
          <div className="rounded-lg border p-3 transition-colors duration-(--duration-quick) has-data-checked:border-brand-primary/40 has-data-checked:bg-brand-primary/5 motion-reduce:transition-none">
            <div className="flex items-start gap-3">
              <Checkbox
                id={agreeId}
                className="mt-0.5"
                checked={agreed}
                onCheckedChange={(checked) => setAgreed(checked === true)}
                disabled={pending}
                required
                aria-describedby={`${agreeId}-hint`}
              />
              <label
                htmlFor={agreeId}
                className="cursor-pointer leading-relaxed font-medium"
              >
                {t.rich("agree", {
                  policy: (chunks) => (
                    <Link
                      href={routes.postingPolicy}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-sm text-brand-primary-ink underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      {chunks}
                      <ExternalLink
                        className="ml-1 inline size-3.5 align-[-0.125em]"
                        aria-hidden
                      />{" "}
                      <span className="sr-only">
                        {tCommon("labels.opensInNewTab")}
                      </span>
                    </Link>
                  ),
                })}
              </label>
            </div>
            <p
              id={`${agreeId}-hint`}
              className="mt-1 pl-7 text-xs leading-relaxed text-muted-foreground"
            >
              {t("agreeHint")}
            </p>
          </div>
        </div>
      }
    ></ConfirmDialog>
  );
}
