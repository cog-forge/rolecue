"use client";
import { ErrorState } from "@/components/ui/error-state";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, LoaderCircle, Scale } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { InfoTip } from "@/components/ui/info-tip";
import { MetricCoverage } from "@/components/feedback/metric-coverage";
import { routes } from "@/config/routes";
import { questionBankKeys } from "@/features/recruiter/question-bank/api/question-bank";
import {
  getPosting,
  jobPostingKeys,
} from "@/features/recruiter/job-postings/api/job-postings";
import { SubmitForReview } from "./submit-for-review";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import { PostingProgress } from "@/features/recruiter/job-postings/components/posting-progress";
import { PostingTabs } from "@/features/recruiter/job-postings/components/posting-tabs";
import { WithdrawReviewDialog } from "@/features/recruiter/job-postings/components/withdraw-review-dialog";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import {
  apiError,
  isAccessDenied,
} from "@/features/recruiter/job-postings/utils/api-error";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import {
  evaluationKeys,
  getMetrics,
  getWeights,
  resetWeights,
  saveWeights,
} from "../api/evaluation";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes-guard";
import type { Metric, PostingWeights } from "../schemas/evaluation-schema";
import { ConfirmDialog } from "./confirm-dialog";
import {
  evaluateDrafts,
  formatPercent,
  formatSum,
  weightDrafts,
  type WeightDrafts,
} from "../utils/weight-drafts";

// Codes after which the cached weights are stale: the posting was approved, or the metrics catalog
// changed. Both lead to reloading the saved weights and the catalog.
const staleCodes = new Set([
  "EVALUATION_WEIGHTS_LOCKED",
  "EVALUATION_METRIC_UNKNOWN",
]);

const metricBarColors = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-4",
  "bg-chart-3",
  "bg-chart-5",
  "bg-tone-teal",
] as const;

const metricDotColors = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-4",
  "bg-chart-3",
  "bg-chart-5",
  "bg-tone-teal",
] as const;

export function EvaluationCriteria({
  postingId,
  embedded = false,
}: {
  postingId: string;
  /** Inside the Questions tab: only the weights, without a header, step bar or tabs of its own. */
  embedded?: boolean;
}) {
  const t = useTranslations("recruiter.evaluation");
  const tCommon = useTranslations("common");
  const navT = useTranslations("common.shell.nav.items");
  const user = useSessionUser();
  const cache = useQueryClient();
  // Remounts the form on the server's values after a save or a refresh.
  const [version, setVersion] = useState(0);
  // Both live here, outside the keyed form, so a remount neither hides the notice nor forgets
  // that leaving the page would lose unsaved weights.
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const weightsKey = evaluationKeys.weights(user.id, postingId);
  const metricsKey = evaluationKeys.metrics(user.id);
  const guard = useUnsavedChangesGuard(dirty);

  const weights = useQuery({
    queryKey: weightsKey,
    queryFn: ({ signal }) => getWeights(postingId, signal),
    staleTime: 15_000,
    retry: false,
  });
  const metrics = useQuery({
    queryKey: metricsKey,
    queryFn: ({ signal }) => getMetrics(signal),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const posting = useQuery({
    queryKey: jobPostingKeys.detail(user.id, postingId),
    queryFn: ({ signal }) => getPosting(postingId, signal),
    staleTime: 15_000,
    retry: false,
  });
  const error = weights.error ?? metrics.error;
  const denied = isAccessDenied(error);
  useEffect(() => {
    // A role or lock change shows up as 401/403; let the session gate re-check access.
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  const back = {
    href: routes.recruiter.jobPostings,
    label: navT("myJobPostings"),
  };

  if (weights.isPending || metrics.isPending)
    return (
      <section className="w-full space-y-6">
        {!embedded && <PageHeader back={back} title={t("title")} />}
        <div role="status" className="space-y-3">
          <Skeleton className="h-64 rounded-xl" />
          <span className="sr-only">{t("loading")}</span>
        </div>
      </section>
    );
  if (weights.isError || metrics.isError || !weights.data || !metrics.data) {
    const notFound = [400, 404].includes(apiError(weights.error).status);
    const failure = denied ? "denied" : notFound ? "notFound" : "failed";
    return (
      <section className="w-full space-y-6">
        {!embedded && <PageHeader back={back} title={t("title")} />}
        <ErrorState
          title={t(`loadError.${failure}.title`)}
          description={
            failure === "failed"
              ? tCommon("messages.tryAgainLater")
              : t(`loadError.${failure}.description`)
          }
        >
          {!denied && !notFound && (
            <Button
              className={cn("mt-4", pillClass)}
              variant="outline"
              disabled={weights.isFetching || metrics.isFetching}
              onClick={() => {
                void weights.refetch();
                void metrics.refetch();
              }}
            >
              {tCommon("actions.tryAgain")}
            </Button>
          )}
        </ErrorState>
      </section>
    );
  }

  const saved = weights.data;
  // A change that left the bank unable to cover every active metric took the posting out of the Admin queue
  // (KAN-377): say so, and reread the screens that show whether it is submitted.
  const afterChange = (next: typeof saved) => {
    setNotice(next.submission_withdrawn ? t("withdrawnNotice") : null);
    if (!next.submission_withdrawn) return;
    void cache.invalidateQueries({ queryKey: questionBankKeys.all(user.id) });
    void cache.invalidateQueries({ queryKey: jobPostingKeys.all(user.id) });
  };
  // Reloads the saved weights and the metrics catalog, then rebuilds the form on them.
  const refresh = () =>
    void Promise.all([
      cache.refetchQueries({ queryKey: weightsKey }),
      cache.refetchQueries({ queryKey: metricsKey }),
    ]).then(() => setVersion((value) => value + 1));
  return (
    <section className="w-full space-y-6">
      {!embedded && (
        <>
          <PageHeader
            back={back}
            title={t("title")}
            description={t("description")}
            actions={
              posting.data && (
                <SubmitForReview posting={posting.data} dirty={dirty} />
              )
            }
          />
          {posting.data && (
            <PostingProgress posting={posting.data} postingId={postingId} />
          )}
          <PostingTabs
            postingId={postingId}
            active="questions"
            status={saved.posting_status}
          />
        </>
      )}
      <div className="space-y-6">
        {notice && (
          <Notice role="status" tone="info">
            <p>{notice}</p>
          </Notice>
        )}
        {saved.editable ? (
          <WeightsForm
            key={version}
            // The Questions tab already shows the coverage above the weights.
            showCoverage={!embedded}
            postingId={postingId}
            metrics={metrics.data}
            saved={saved}
            inReview={
              posting.data?.status === "pending" &&
              Boolean(posting.data?.review_submitted)
            }
            onDirtyChange={setDirty}
            onSaved={(next) => {
              cache.setQueryData(weightsKey, next);
              afterChange(next);
              setVersion((value) => value + 1);
            }}
            onReset={(next) => {
              cache.setQueryData(weightsKey, next);
              afterChange(next);
              refresh();
            }}
            onStale={() => {
              setNotice(t("staleNotice"));
              refresh();
            }}
          />
        ) : (
          <ReadOnlyWeights saved={saved} />
        )}
        <ConfirmDialog
          open={guard.leaving}
          title={t("leaveDialog.title")}
          description={t("leaveDialog.description")}
          cancelLabel={t("leaveDialog.stay")}
          confirmLabel={t("leaveDialog.leave")}
          onCancel={guard.stay}
          onConfirm={guard.leave}
        />
      </div>
    </section>
  );
}

function WeightsForm({
  postingId,
  metrics,
  saved,
  inReview = false,
  onSaved,
  onReset,
  onStale,
  onDirtyChange,
  showCoverage,
}: {
  postingId: string;
  metrics: readonly Metric[];
  saved: PostingWeights;
  inReview?: boolean;
  onSaved: (saved: PostingWeights) => void;
  onReset: (defaults: PostingWeights) => void;
  onStale: () => void;
  onDirtyChange: (dirty: boolean) => void;
  showCoverage: boolean;
}) {
  const t = useTranslations("recruiter.evaluation");
  const tCommon = useTranslations("common");
  const draftsT = useTranslations("recruiter.evaluation.drafts");
  const errorsT = useTranslations("errors");
  const fmt = useFormatters();
  const cache = useQueryClient();
  const form = useForm<{ drafts: WeightDrafts }>({
    defaultValues: { drafts: weightDrafts(metrics, saved) },
  });
  const drafts = useWatch({ control: form.control, name: "drafts" });
  const evaluation = evaluateDrafts(metrics, drafts, saved.total, draftsT, fmt);
  const dirty = form.formState.isDirty;

  const save = useMutation({
    mutationFn: (body: NonNullable<typeof evaluation.body>) =>
      saveWeights(postingId, body),
    retry: false,
    onSuccess: (next) => {
      onSaved(next);
      gooeyToast.success(t("toast.saved"));
    },
    onError: (failure) => {
      if (isAccessDenied(failure))
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
      const { code } = apiError(failure);
      if (code && staleCodes.has(code)) onStale();
    },
  });

  // Back to the equal-split defaults (Decision 13a): the saved set is deleted, not overwritten.
  const [confirmReset, setConfirmReset] = useState(false);
  const [pendingWithdrawBody, setPendingWithdrawBody] = useState<NonNullable<
    typeof evaluation.body
  > | null>(null);
  const reset = useMutation({
    mutationFn: () => resetWeights(postingId),
    retry: false,
    onSuccess: (next) => {
      setConfirmReset(false);
      onReset(next);
      gooeyToast.success(t("toast.restored"));
    },
    onError: (failure) => {
      if (isAccessDenied(failure))
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
      const { code } = apiError(failure);
      if (code && staleCodes.has(code)) {
        setConfirmReset(false);
        onStale();
      }
    },
  });
  const busy = save.isPending || reset.isPending;

  // Tell the page whether leaving it would lose weights; a remount of the form resets it. The page
  // owns the guard, so it survives that remount.
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  // The server's own text is never shown: the message is chosen by the error code.
  const serverError =
    save.isError && !staleCodes.has(apiError(save.error).code ?? "")
      ? isAccessDenied(save.error)
        ? t("editDenied")
        : t("saveError", {
            reason: apiErrorMessage(errorsT, save.error, t("saveFailed")),
          })
      : null;
  const resetError =
    reset.isError && !staleCodes.has(apiError(reset.error).code ?? "")
      ? isAccessDenied(reset.error)
        ? t("editDenied")
        : apiErrorMessage(errorsT, reset.error, t("resetFailed"))
      : null;
  const sumLabel =
    saved.total > 0
      ? t("sumOf", {
          sum: formatSum(evaluation.sum, saved.total, fmt),
          total: formatPercent(saved.total, fmt),
        })
      : formatPercent(evaluation.sum, fmt);
  // How the equal-split defaults are described: split a total, or every metric counting the same.
  const splitMode = saved.total > 0 ? "split" : "same";
  const splitTotal = formatPercent(saved.total, fmt);
  const totalTarget =
    saved.total > 0 ? saved.total : Math.max(evaluation.sum, 100);
  const splitEqually = () => {
    if (!metrics.length) return;
    const total = saved.total > 0 ? saved.total : 100;
    const base = Math.floor(total / metrics.length);
    const remainder = total - base * metrics.length;
    metrics.forEach((metric, index) => {
      const value = base + (index < remainder ? 1 : 0);
      form.setValue(`drafts.${metric.id}`, String(value), {
        shouldDirty: true,
        shouldValidate: true,
      });
    });
  };

  return (
    <form
      noValidate
      aria-label={t("title")}
      className="space-y-6"
      onSubmit={form.handleSubmit(() => {
        if (save.isPending || !evaluation.body || !dirty) return;
        if (inReview) {
          setPendingWithdrawBody(evaluation.body);
          return;
        }
        save.mutate(evaluation.body);
      })}
    >
      {showCoverage && (
        <MetricCoverage coverage={saved.coverage} audience="recruiter" />
      )}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
          <div className="flex items-center gap-2">
            <h2 className="flex items-center gap-2 text-xl leading-tight font-bold">
              <Scale className="size-4 text-rolecue-brand" aria-hidden />
              {t("weights.title")}
            </h2>
            {saved.using_defaults && (
              <InfoTip label={t("defaults.title")}>
                <strong className="block">{t("defaults.title")}</strong>
                {t("defaults.body", { mode: splitMode, total: splitTotal })}
              </InfoTip>
            )}
          </div>
          {metrics.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-full px-3 text-xs"
              disabled={busy}
              onClick={splitEqually}
            >
              {t("weights.splitEqually")}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <TooltipProvider delayDuration={150}>
            <div className="space-y-1.5">
              <div
                aria-label={t("weights.distribution")}
                className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
              >
                {metrics.map((metric, index) => {
                  const numeric = Number(drafts?.[metric.id] ?? 0);
                  const pct =
                    Number.isFinite(numeric) && numeric > 0 && totalTarget > 0
                      ? Math.min(100, (numeric / totalTarget) * 100)
                      : 0;
                  if (pct <= 0) return null;
                  return (
                    <Tooltip key={metric.id}>
                      <TooltipTrigger asChild>
                        <div
                          className={cn(
                            "h-full transition-all duration-(--duration-fast) first:rounded-l-full last:rounded-r-full",
                            metricBarColors[index % metricBarColors.length],
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </TooltipTrigger>
                      <TooltipContent>
                        {metric.name}: {numeric}%
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          </TooltipProvider>
          <ul className="divide-y rounded-2xl bg-card shadow-card ring-1 ring-border/70">
            {metrics.map((metric, index) => {
              const id = `weight-${metric.id}`;
              const error = evaluation.fieldErrors[metric.id];
              const numeric = Number(drafts?.[metric.id] ?? 0);
              const barPct =
                Number.isFinite(numeric) && numeric > 0 && totalTarget > 0
                  ? Math.min(100, (numeric / totalTarget) * 100)
                  : 0;
              return (
                <li
                  key={metric.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/25"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className={cn(
                          "size-2.5 shrink-0 rounded-full",
                          metricDotColors[index % metricDotColors.length],
                        )}
                      />
                      <label
                        htmlFor={id}
                        className="min-w-0 text-sm font-semibold text-foreground [overflow-wrap:anywhere]"
                      >
                        {metric.name}
                      </label>
                    </div>
                    <div
                      aria-hidden
                      className="h-2 w-full overflow-hidden rounded-full bg-secondary dark:bg-muted"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-(--duration-fast)",
                          metricBarColors[index % metricBarColors.length],
                        )}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      placeholder="0"
                      className="h-10 w-24 text-right font-semibold tabular-nums"
                      disabled={busy}
                      aria-invalid={error !== undefined}
                      aria-describedby={error ? `${id}-error` : undefined}
                      {...form.register(`drafts.${metric.id}`)}
                    />
                    <span
                      aria-hidden
                      className="text-sm font-medium text-muted-foreground"
                    >
                      %
                    </span>
                  </div>
                  {error && (
                    <p
                      id={`${id}-error`}
                      role="alert"
                      className="w-full text-sm text-destructive"
                    >
                      {error}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <p
            role="status"
            aria-live="polite"
            className={cn(
              "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-sm",
              evaluation.valid
                ? "border-tone-mint/25 bg-tone-mint-soft text-tone-mint"
                : "border-tone-sun/25 bg-tone-sun-soft text-tone-sun",
            )}
          >
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {evaluation.valid ? (
                <CheckCircle2 className="size-4" aria-hidden />
              ) : (
                <AlertCircle className="size-4" aria-hidden />
              )}
              {t("weights.total")}
            </span>
            <span className="font-bold tabular-nums">{sumLabel}</span>
          </p>
          {evaluation.formError && dirty && (
            <p role="alert" className="text-sm text-destructive">
              {evaluation.formError}
            </p>
          )}
          {serverError && (
            <p role="alert" className="text-sm text-destructive">
              {serverError}
            </p>
          )}
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          className="h-11"
          disabled={
            !dirty || !evaluation.valid || busy || form.formState.isSubmitting
          }
          aria-busy={save.isPending}
        >
          {save.isPending && (
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden
            />
          )}
          {save.isPending ? tCommon("actions.saving") : t("save")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-11"
          disabled={!dirty || busy}
          onClick={() => form.reset()}
        >
          {t("discard")}
        </Button>
        <p
          role="status"
          aria-live="polite"
          className="text-xs text-muted-foreground"
        >
          {save.isPending
            ? tCommon("actions.saving")
            : dirty
              ? t("unsaved")
              : ""}
        </p>
        {saved.configured && (
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:ml-auto"
            disabled={busy}
            onClick={() => {
              reset.reset();
              setConfirmReset(true);
            }}
          >
            {t("resetDefault")}
          </Button>
        )}
      </div>
      <WithdrawReviewDialog
        onlyIfUncovered
        open={pendingWithdrawBody !== null}
        pending={save.isPending}
        onCancel={() => setPendingWithdrawBody(null)}
        onConfirm={() => {
          if (!pendingWithdrawBody) return;
          const body = pendingWithdrawBody;
          setPendingWithdrawBody(null);
          save.mutate(body);
        }}
      />
      <ConfirmDialog
        open={confirmReset}
        title={t("resetDialog.title")}
        description={t("resetDialog.description", {
          mode: splitMode,
          total: splitTotal,
          dirty: dirty ? "yes" : "no",
        })}
        warning={inReview ? t("resetDialog.withdrawWarning") : undefined}
        cancelLabel={t("resetDialog.cancel")}
        confirmLabel={
          inReview ? t("resetDialog.confirmWithdraw") : t("resetDialog.confirm")
        }
        pendingLabel={t("resetDialog.pending")}
        pending={reset.isPending}
        error={resetError}
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => reset.mutate()}
      />
    </form>
  );
}

function ReadOnlyWeights({ saved }: { saved: PostingWeights }) {
  const t = useTranslations("recruiter.evaluation");
  const fmt = useFormatters();
  const sum = saved.weights.reduce((acc, weight) => acc + weight.percentage, 0);
  const totalTarget = sum > 0 ? sum : 100;
  return (
    <div className="space-y-6">
      <Notice tone="locked">
        <p>{t("readOnly.locked")}</p>
      </Notice>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <Scale className="size-4 text-rolecue-brand" aria-hidden />
            <h2 className="text-xl leading-tight font-bold">
              {t("weights.title")}
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {saved.using_defaults && (
            <p className="text-sm text-muted-foreground">
              {t("readOnly.noCustom")}
            </p>
          )}
          <div
            aria-label={t("weights.distribution")}
            className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
          >
            {saved.weights.map((weight, index) => {
              const pct = Math.min(
                100,
                (weight.percentage / totalTarget) * 100,
              );
              if (pct <= 0) return null;
              return (
                <div
                  key={weight.metric_id}
                  title={`${weight.name}: ${weight.percentage}%`}
                  className={cn(
                    "h-full first:rounded-l-full last:rounded-r-full",
                    metricBarColors[index % metricBarColors.length],
                  )}
                  style={{ width: `${pct}%` }}
                />
              );
            })}
          </div>
          <ul className="divide-y rounded-2xl bg-card shadow-card ring-1 ring-border/70 text-sm">
            {saved.weights.map((weight, index) => {
              const barPct = Math.min(
                100,
                (weight.percentage / totalTarget) * 100,
              );
              return (
                <li
                  key={weight.metric_id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className={cn(
                          "size-2.5 shrink-0 rounded-full",
                          metricDotColors[index % metricDotColors.length],
                        )}
                      />
                      <span className="font-semibold text-foreground [overflow-wrap:anywhere]">
                        {weight.name}
                      </span>
                    </div>
                    <div
                      aria-hidden
                      className="h-2 w-full overflow-hidden rounded-full bg-secondary dark:bg-muted"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full",
                          metricBarColors[index % metricBarColors.length],
                        )}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                  <span className="rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs font-bold tabular-nums">
                    {formatPercent(weight.percentage, fmt)}%
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="flex items-center justify-between rounded-xl bg-muted px-3.5 py-2.5 text-sm">
            <span className="font-semibold">{t("weights.total")}</span>
            <span className="font-bold tabular-nums">
              {formatPercent(sum, fmt)}%
            </span>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
