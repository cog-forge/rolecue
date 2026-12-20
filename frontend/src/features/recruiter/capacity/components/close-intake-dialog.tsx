"use client";

import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { CapacityState } from "../schemas/capacity-schema";

// Confirms Close Intake before the call. Closing is the only intake action; there is no reopen.
export function CloseIntakeDialog({
  open,
  pending,
  error,
  capacity,
  submittedTotal,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  pending: boolean;
  error: string | null;
  capacity?: CapacityState;
  submittedTotal?: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("recruiter.capacity.closeDialog");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const isFunded = Boolean(
    capacity?.funded && capacity.interview_slot !== null,
  );
  const refundableCoins =
    isFunded && capacity ? capacity.refundable * capacity.price_per_slot : 0;
  const intakeClosed =
    capacity !== undefined && capacity.posting_status !== "open";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onCancel();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {capacity && !isFunded ? t("titleUnfunded") : t("title")}
          </DialogTitle>
          <DialogDescription>
            {capacity && !isFunded
              ? t("descriptionUnfunded")
              : t("description")}
          </DialogDescription>
        </DialogHeader>
        {capacity && isFunded && capacity.interview_slot !== null && (
          <div
            className="space-y-3 rounded-xl border border-border/80 bg-muted/35 p-4 text-sm"
            aria-label={t("summaryLabel")}
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("fundedSlots")}
                </dt>
                <dd className="font-semibold tabular-nums">
                  {fmt.number(capacity.interview_slot)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("approvedCvs")}
                </dt>
                <dd className="font-semibold tabular-nums">
                  {fmt.number(capacity.cv_approvals)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("startedInterviews")}
                </dt>
                <dd className="font-semibold tabular-nums">
                  {fmt.number(capacity.consumed)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("openSlots")}
                </dt>
                <dd className="font-semibold tabular-nums">
                  {fmt.number(capacity.available_to_approve)}
                </dd>
              </div>
              {submittedTotal !== undefined && (
                <div>
                  <dt className="text-xs text-muted-foreground">
                    {t("submittedCvs")}
                  </dt>
                  <dd className="font-semibold tabular-nums">
                    {fmt.number(submittedTotal)}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("refundableLabel")}
                </dt>
                <dd className="font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">
                  {fmt.coins(refundableCoins)}
                </dd>
              </div>
            </dl>
            <p className="border-t border-border/60 pt-2.5 text-xs leading-relaxed text-muted-foreground tabular-nums">
              {capacity.refundable > 0
                ? t("refundableHint", {
                    amount: fmt.coins(refundableCoins),
                    slots: capacity.refundable,
                  })
                : t("refundableNone")}
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="h-11 cursor-pointer"
            disabled={pending}
            onClick={onCancel}
          >
            {tCommon("actions.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="h-11 cursor-pointer disabled:cursor-not-allowed"
            disabled={pending || intakeClosed}
            aria-busy={pending}
            onClick={onConfirm}
          >
            {pending && (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            )}
            {capacity && !isFunded
              ? pending
                ? t("pendingUnfunded")
                : t("confirmUnfunded")
              : pending
                ? t("pending")
                : t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
