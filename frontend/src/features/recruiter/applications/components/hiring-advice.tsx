"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { LoaderCircle, Sparkles, ThumbsDown, ThumbsUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  applicationKeys,
  getHiringAdvice,
  requestHiringAdvice,
} from "../api/applications";
import type { ApplicationInterview } from "../schemas/application-detail-schema";
import type { HiringAdvice as Advice } from "../schemas/hiring-advice-schema";
import { formatDeadline } from "../utils/application-dates";
import { useApplicationErrorMessage } from "../utils/application-errors";
import { apiError } from "@/features/recruiter/job-postings/utils/api-error";
import { useFormatters } from "@/lib/i18n/use-formatters";

// The Recruiter's on-demand AI hiring advice for an interviewed Application. Nothing here runs by itself: the
// card only reads what is already stored, and the models are called when the Recruiter presses the button.
// It is advice, labelled as AI output; it never fills in or enables the final decision.
export function HiringAdvice({
  postingId,
  applicationId,
  interview,
  readOnly = false,
}: {
  postingId: string;
  applicationId: string;
  interview: ApplicationInterview | null;
  readOnly?: boolean;
}) {
  const t = useTranslations("recruiter.applications.advice");
  const tCommon = useTranslations("common");
  const errorMessage = useApplicationErrorMessage();
  const user = useSessionUser();
  const cache = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const key = applicationKeys.advice(user.id, postingId, applicationId);

  const state = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getHiringAdvice(postingId, applicationId, signal),
    retry: false,
  });
  const ask = useMutation({
    mutationFn: () => requestHiringAdvice(postingId, applicationId),
    retry: false,
    onSuccess: (advice) => {
      cache.setQueryData(key, { available: true, advice });
    },
  });

  // This screen words INTERVIEW_NOT_COMPLETED for the transcript, so the advice says its own: it needs a
  // completed evaluation with a score.
  const adviceError = (error: unknown) =>
    apiError(error).code === "INTERVIEW_NOT_COMPLETED"
      ? t("notReady")
      : errorMessage(error, t("failed"));

  // The feature is optional: while it loads, when the server has it off, and when the read fails, the screen
  // simply has no advice card. After the final decision (readOnly), only stored advice is shown.
  // Stored advice stays readable when the server can no longer produce a new one.
  if (!state.data || (!state.data.available && !state.data.advice)) return null;

  const advice = state.data.advice;
  if (!advice && readOnly) return null;
  const ready = interview?.status === "completed" && interview.score !== null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("heading")}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {advice ? (
          <AdviceResult advice={advice} />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t("intro")}</p>
            <div className="space-y-2">
              <Button
                className="h-11"
                variant="outline"
                disabled={!ready || ask.isPending}
                aria-busy={ask.isPending}
                aria-describedby={ready ? undefined : "advice-not-ready"}
                onClick={() => {
                  ask.reset();
                  setConfirmOpen(true);
                }}
              >
                {ask.isPending ? (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                ) : (
                  <Sparkles className="size-4" aria-hidden />
                )}
                {ask.isPending ? t("asking") : t("button")}
              </Button>
              {!ready ? (
                <p
                  id="advice-not-ready"
                  className="text-sm text-muted-foreground"
                >
                  {t("notReady")}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">{t("privacy")}</p>
              )}
            </div>
            {ask.isError && (
              <p role="alert" className="text-sm text-destructive">
                {adviceError(ask.error)}
              </p>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("confirmTitle")}</DialogTitle>
            <DialogDescription>{t("confirmBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => setConfirmOpen(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="button"
              className="h-11"
              onClick={() => {
                setConfirmOpen(false);
                ask.reset();
                ask.mutate();
              }}
            >
              {t("confirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function AdviceResult({ advice }: { advice: Advice }) {
  const t = useTranslations("recruiter.applications.advice");
  const fmt = useFormatters();
  const hire = advice.verdict === "hire";
  const Icon = hire ? ThumbsUp : ThumbsDown;
  return (
    <div className="space-y-4" aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <Badge
          variant={hire ? "positive" : "outline"}
          className="h-7 px-3 text-sm"
        >
          <Icon aria-hidden />
          {t(`verdict.${advice.verdict}`)}
        </Badge>
        <span className="text-sm tabular-nums text-muted-foreground">
          {t("confidence", { percent: Math.round(advice.confidence * 100) })}
        </span>
      </div>
      <p className="text-sm leading-relaxed">{advice.summary}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <PointList title={t("strengths")} points={advice.strengths} />
        <PointList title={t("concerns")} points={advice.concerns} />
      </div>
      {advice.explanation_source === "scores" && (
        <p className="text-sm text-muted-foreground">{t("fromScores")}</p>
      )}
      <p className="text-xs text-muted-foreground">
        {t("disclaimer")}{" "}
        <time dateTime={advice.generated_at} title={advice.generated_at}>
          {t("generated", { date: formatDeadline(advice.generated_at, fmt) })}
        </time>
      </p>
    </div>
  );
}

function PointList({ title, points }: { title: string; points: string[] }) {
  if (points.length === 0) return null;
  return (
    <section>
      <h3 className="text-lg font-bold">{title}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {points.map((point, index) => (
          <li key={index}>{point}</li>
        ))}
      </ul>
    </section>
  );
}
