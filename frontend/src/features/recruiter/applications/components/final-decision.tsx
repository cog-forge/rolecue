"use client";

import { useEffect, useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { LoaderCircle } from "lucide-react";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { walletKeys } from "@/features/billing/api/wallet";
import { capacityKeys } from "@/features/recruiter/capacity/api/capacity";
import { dashboardKeys } from "@/features/recruiter/dashboard/api/dashboard";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import {
  apiError,
  isAccessDenied,
} from "@/features/recruiter/job-postings/utils/api-error";
import { applicationKeys, decideApplication } from "../api/applications";
import type { ApplicationDetail } from "../schemas/application-detail-schema";
import { formatDeadline } from "../utils/application-dates";
import { useApplicationErrorMessage } from "../utils/application-errors";
import { RejectDialog } from "./reject-dialog";
import { useFormatters } from "@/lib/i18n/use-formatters";

// Codes that mean the detail on screen is out of date: the Application left the interviewed state,
// the final review is still locked, or the Application is gone. The detail is reloaded.
const staleCodes = new Set([
  "APPLICATION_NOT_INTERVIEWED",
  "FINAL_REVIEW_LOCKED",
  "APPLICATION_NOT_FOUND",
]);
// setTimeout wraps past 2^31-1 ms, which would fire straight away.
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;
// A reload that still finds the gate locked (browser clock ahead of the server) retries this often.
const UNLOCK_RETRY_MS = 3000;
const MAX_UNLOCK_RELOADS = 5;

// The final Approve / Reject for an interviewed Application. The gate comes from the server
// (final_review.can_decide, opens_at); the screen only shows it. Nothing changes until the server
// confirms, after which the detail is reloaded.
export function FinalDecision({
  postingId,
  applicationId,
  application,
  onRefresh,
  isRefreshing = false,
}: {
  postingId: string;
  applicationId: string;
  application: ApplicationDetail;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}) {
  const t = useTranslations("recruiter.applications");
  const tCommon = useTranslations("common");
  const errorMessage = useApplicationErrorMessage();
  const fmt = useFormatters();
  const user = useSessionUser();
  const cache = useQueryClient();
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reviewedEvidence, setReviewedEvidence] = useState(false);
  // Without a score the decision rests on the recording and the transcript alone.
  const unscored = (application.interview?.score ?? null) === null;
  const unconfirmed = unscored && !reviewedEvidence;
  const lockedId = useId();
  const review = application.final_review ?? null;
  const decidable = review?.can_decide === true;
  const opensAt = review?.opens_at ?? null;

  // The controls unlock on their own when opens_at arrives: reload the detail then. The server clock
  // decides, so a browser clock that runs ahead can reload too early; the detail is then still locked
  // and the timer re-arms a few seconds later, a bounded number of times.
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    if (
      application.status !== "interviewed" ||
      decidable ||
      !opensAt ||
      reloads > MAX_UNLOCK_RELOADS
    )
      return;
    const delay = Math.min(
      MAX_TIMER_DELAY_MS,
      Math.max(
        reloads === 0 ? 1000 : UNLOCK_RETRY_MS,
        Date.parse(opensAt) - Date.now(),
      ),
    );
    const timer = window.setTimeout(() => {
      void cache
        .invalidateQueries({
          queryKey: applicationKeys.detail(user.id, postingId, applicationId),
        })
        .then(() => setReloads((count) => count + 1));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [cache, user.id, postingId, applicationId, decidable, opensAt, reloads]);

  const detailKey = applicationKeys.detail(user.id, postingId, applicationId);
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: detailKey });
    void cache.invalidateQueries({
      queryKey: [...applicationKeys.all(user.id), "own"],
    });
    void cache.invalidateQueries({
      queryKey: [...applicationKeys.all(user.id), "posting"],
    });
    void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
    // The last decision can close the posting and refund its unused slots, so the balance and the capacity
    // panel change without the Recruiter doing anything else.
    void cache.invalidateQueries({ queryKey: walletKeys.all(user.id) });
    void cache.invalidateQueries({ queryKey: capacityKeys.all(user.id) });
  };
  const onFailure = (failure: unknown) => {
    // A role or lock change shows up as 401/403; let the session gate re-check access.
    if (isAccessDenied(failure))
      void cache.invalidateQueries({ queryKey: ["auth", "me"] });
    const { code } = apiError(failure);
    if (code && staleCodes.has(code))
      void cache.invalidateQueries({ queryKey: detailKey });
  };

  const approve = useMutation({
    mutationFn: () => decideApplication(postingId, applicationId, "approve"),
    retry: false,
    onSuccess: (updated) => {
      cache.setQueryData<ApplicationDetail>(detailKey, updated);
      refresh();
      setApproveOpen(false);
      gooeyToast.success(t("final.approvedToast"));
    },
    onError: (failure) => {
      setApproveOpen(false);
      onFailure(failure);
    },
  });

  const reject = useMutation({
    mutationFn: (reason: string | undefined) =>
      decideApplication(postingId, applicationId, "reject", reason),
    retry: false,
    onSuccess: (updated) => {
      cache.setQueryData<ApplicationDetail>(detailKey, updated);
      refresh();
      setRejectOpen(false);
      gooeyToast.success(t("final.rejectedToast"));
    },
    onError: onFailure,
  });

  if (application.status !== "interviewed") {
    // Keep a conflict failure (for example APPLICATION_NOT_INTERVIEWED) visible even after the
    // stale refetch transitions the Application out of the interviewed state.
    const failure = approve.isError
      ? errorMessage(approve.error, t("final.approveFailed"))
      : reject.isError
        ? errorMessage(reject.error, t("final.rejectFailed"))
        : null;
    return failure ? (
      <Notice role="alert" tone="warning" title={t("screening.noChangeTitle")}>
        <p className="text-muted-foreground">{failure}</p>
      </Notice>
    ) : null;
  }

  const approveError = approve.isError
    ? errorMessage(approve.error, t("final.approveFailed"))
    : null;
  const busy = approve.isPending || reject.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("final.heading")}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {!decidable && (
          <Notice tone="locked" title={t("final.lockedTitle")}>
            <p id={lockedId} className="text-muted-foreground">
              {opensAt
                ? t("final.lockedOpensAt", {
                    date: formatDeadline(opensAt, fmt),
                  })
                : t("final.lockedNoDate")}
            </p>
            <div className="pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="bg-card"
                disabled={isRefreshing}
                aria-busy={isRefreshing}
                onClick={() => {
                  setReloads(0);
                  if (onRefresh) onRefresh();
                  else void cache.invalidateQueries({ queryKey: detailKey });
                }}
              >
                {isRefreshing && (
                  <LoaderCircle
                    className="size-3.5 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                )}
                {isRefreshing ? t("final.checking") : t("final.checkAgain")}
              </Button>
            </div>
          </Notice>
        )}
        <div className="flex flex-wrap gap-3">
          <Button
            className="h-11"
            disabled={!decidable || busy}
            aria-describedby={decidable ? undefined : lockedId}
            onClick={() => {
              approve.reset();
              setReviewedEvidence(false);
              setApproveOpen(true);
            }}
          >
            {t("final.approve")}
          </Button>
          <Button
            variant="outline"
            className="h-11"
            disabled={!decidable || busy}
            aria-describedby={decidable ? undefined : lockedId}
            onClick={() => {
              reject.reset();
              setRejectOpen(true);
            }}
          >
            {t("final.reject")}
          </Button>
        </div>
        {approveError && (
          <p role="alert" className="text-sm text-destructive">
            {approveError}
          </p>
        )}
      </CardContent>

      <Dialog
        open={approveOpen}
        onOpenChange={(open) => {
          if (!open && !approve.isPending) setApproveOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("final.approveTitle")}</DialogTitle>
            <DialogDescription>
              {t("final.approveBody", { name: application.candidate.name })}{" "}
              {t("final.irreversible")}
            </DialogDescription>
          </DialogHeader>
          {unscored && (
            <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <p className="font-medium text-destructive">
                {t("final.unscored")}
              </p>
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <Checkbox
                  checked={reviewedEvidence}
                  onCheckedChange={(value) =>
                    setReviewedEvidence(value === true)
                  }
                />
                <span>{t("final.unscoredConfirm")}</span>
              </label>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={approve.isPending}
              onClick={() => setApproveOpen(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="button"
              className="h-11"
              disabled={approve.isPending || unconfirmed}
              aria-busy={approve.isPending}
              onClick={() => approve.mutate()}
            >
              {approve.isPending && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {approve.isPending
                ? t("dialog.approving")
                : t("dialog.confirmApproval")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RejectDialog
        open={rejectOpen}
        pending={reject.isPending}
        error={
          reject.isError
            ? errorMessage(reject.error, t("final.rejectFailed"))
            : null
        }
        title={t("final.rejectTitle")}
        description={t("reject.requiredDescription")}
        required
        submitLabel={t("final.reject")}
        formLabel={t("final.reject")}
        onCancel={() => setRejectOpen(false)}
        onSubmit={(reason) => reject.mutate(reason)}
      />
    </Card>
  );
}
