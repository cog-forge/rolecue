"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck, LoaderCircle, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { policyText, postingPolicy } from "@/lib/posting-policy/posting-policy";
import { onlyFields } from "@/lib/forms/server-field-errors";
import { useFormServerErrors } from "@/lib/forms/use-server-field-errors";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  MAX_REJECT_REASON,
  createRejectFormSchema,
  rejectReasonLength,
  type AIReviewSummary,
  type RejectDraft,
  type RejectValues,
} from "../schemas/moderation-schema";
import {
  rejectValues,
  suggestedReason,
  suggestedRuleIds,
} from "../utils/ai-review";
import { RulePicker } from "./rule-picker";

export type Decision = "approve" | "reject";

const rejectFields = onlyFields("rule_ids", "reject_reason");

// One dialog (ADM-05-SUB1) records the decision. Approve only confirms; Reject needs the policy rules the
// posting breaks and a reason the recruiter will read. Both start from the AI review, if there is one, until
// the Admin changes them. The draft survives a failed request because the dialog stays open.
export function DecisionDialog({
  decision,
  title,
  review,
  pending,
  error,
  onCancel,
  onApprove,
  onReject,
}: {
  decision: Decision | null;
  title: string;
  review: AIReviewSummary | null;
  pending: boolean;
  /** The failed request, or null. */
  error: unknown;
  onCancel: () => void;
  onApprove: () => void;
  onReject: (values: RejectValues) => void;
}) {
  const fmt = useFormatters();
  const t = useTranslations("admin.moderation.dialog");
  const tCommon = useTranslations("common");
  const tReview = useTranslations("admin.moderation.review");
  const v = useTranslations("admin.moderation.validation");
  const errorMessage = useApiErrorMessage();
  const schema = useMemo(
    () => createRejectFormSchema(v, (draft) => rejectValues(draft, review)),
    [v, review],
  );
  const {
    handleSubmit,
    control,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<RejectDraft, unknown, RejectValues>({
    resolver: zodResolver(schema),
    defaultValues: { rule_ids: null, reject_reason: null },
    mode: "onTouched",
  });
  const [pickedRules, typedReason] = useWatch({
    control,
    name: ["rule_ids", "reject_reason"],
  });
  const { rule_ids: ruleIds, reject_reason: reason } = rejectValues(
    { rule_ids: pickedRules, reject_reason: typedReason },
    review,
  );
  const prefilled = typedReason === null && reason !== "";
  // A refused rule or reason is explained under its control; anything else is the line above the buttons.
  const shownInFields = useFormServerErrors(setError, error, rejectFields);
  const reject = decision === "reject";
  // Approving over a broken rule is the Admin's call, but never by one absent-minded click.
  const locale = useLocale();
  const [checkedViolations, setCheckedViolations] = useState(false);
  const violations = (review?.policy_checks ?? []).filter(
    (check) =>
      check.status === "violation" &&
      (check.severity === "block" || check.severity === "must_fix"),
  );
  const unconfirmed = !reject && violations.length > 0 && !checkedViolations;
  const reasonError = errors.reject_reason?.message;
  const emphasize = (chunks: ReactNode) => (
    <span className="font-medium text-foreground">{chunks}</span>
  );

  return (
    <Dialog
      open={decision !== null}
      onOpenChange={(open) => {
        if (!open) setCheckedViolations(false);
        if (!open && !pending) onCancel();
      }}
    >
      <DialogContent
        className={cn(
          "flex max-h-[calc(100dvh-2rem)] flex-col",
          reject ? "sm:max-w-xl" : "sm:max-w-lg",
        )}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-8">
            {reject ? (
              <XCircle
                className="size-5 shrink-0 text-destructive"
                aria-hidden
              />
            ) : (
              <CircleCheck
                className="size-5 shrink-0 text-tone-mint"
                aria-hidden
              />
            )}
            {reject ? t("rejectTitle") : t("approveTitle")}
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            {t.rich(reject ? "rejectDescription" : "approveDescription", {
              title,
              emphasis: emphasize,
            })}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          aria-label={reject ? t("rejectForm") : t("approveForm")}
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || unconfirmed) return;
            if (reject)
              void handleSubmit((values) =>
                onReject({
                  ...values,
                  reject_reason: values.reject_reason.trim(),
                }),
              )(event);
            else onApprove();
          }}
        >
          {!reject && violations.length > 0 && (
            <div className="min-h-0 space-y-2 overflow-y-auto rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <p className="font-medium text-destructive">
                {t("violationsTitle", { count: violations.length })}
              </p>
              <ul className="space-y-1">
                {violations.map((check) => {
                  const rule = postingPolicy.rules.find(
                    (r) => r.id === check.rule_id,
                  );
                  return (
                    <li key={check.rule_id}>
                      <span className="font-semibold tabular-nums">
                        {check.rule_id}
                      </span>{" "}
                      {rule && policyText(rule.title, locale)}
                    </li>
                  );
                })}
              </ul>
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <Checkbox
                  checked={checkedViolations}
                  onCheckedChange={(value) =>
                    setCheckedViolations(value === true)
                  }
                  disabled={pending}
                />
                <span>{t("violationsConfirm")}</span>
              </label>
            </div>
          )}
          {reject && (
            <div className="-mx-4 min-h-0 space-y-4 overflow-y-auto px-4 pb-1">
              <Controller
                control={control}
                name="rule_ids"
                render={({ field }) => (
                  <RulePicker
                    ref={field.ref}
                    value={ruleIds}
                    suggested={suggestedRuleIds(review)}
                    disabled={pending}
                    error={errors.rule_ids?.message}
                    onChange={(next) => {
                      field.onChange(next);
                      // The untouched reason follows the rules, so "write a reason" may be answered now.
                      if (typedReason === null && suggestedReason(review, next))
                        clearErrors("reject_reason");
                    }}
                  />
                )}
              />
              <div className="space-y-2">
                <label htmlFor="reject-reason" className="text-sm font-medium">
                  {t("reasonLabel")}{" "}
                  <span className="text-muted-foreground">{t("required")}</span>
                </label>
                <Controller
                  control={control}
                  name="reject_reason"
                  render={({ field }) => (
                    <Textarea
                      {...field}
                      id="reject-reason"
                      // A fixed height: a long suggestion scrolls instead of stretching the dialog.
                      className="field-sizing-fixed"
                      rows={5}
                      value={reason}
                      disabled={pending}
                      aria-invalid={!!reasonError}
                      aria-describedby={[
                        "reject-reason-hint",
                        reasonError ? "reject-reason-error" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    />
                  )}
                />
                <p
                  id="reject-reason-hint"
                  className="flex justify-between gap-3 text-xs text-muted-foreground"
                >
                  <span>
                    {prefilled ? t("reasonPrefilled") : t("reasonHint")}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {fmt.number(rejectReasonLength(reason))}/
                    {fmt.number(MAX_REJECT_REASON)}
                  </span>
                </p>
                {reasonError && (
                  <p
                    id="reject-reason-error"
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {reasonError}
                  </p>
                )}
              </div>
            </div>
          )}
          {error !== null && !shownInFields && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(error, tReview("saveFailed"))}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-4"
              disabled={pending}
              onClick={onCancel}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="submit"
              variant={reject ? "destructive" : "default"}
              className="h-9 px-4"
              disabled={pending || unconfirmed}
              aria-busy={pending}
            >
              {pending && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {pending
                ? reject
                  ? t("rejecting")
                  : t("approving")
                : reject
                  ? t("reject")
                  : t("approve")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
