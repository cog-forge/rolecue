"use client";

import { useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { LoaderCircle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Textarea } from "@/components/ui/textarea";
import { readApiError } from "@/lib/i18n/api-errors";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { reasonSchema } from "../schemas/marketplace-schema";

export type ListingAction =
  "submit" | "delist" | "approve" | "reject" | "suspend";
export function ListingActionDialog({
  action,
  targetName,
  onConfirm,
  onClose,
  onReload,
}: {
  action: ListingAction;
  targetName?: string;
  // imageSharingConsent is the seller's answer to the consent shown on submit (false for other actions).
  onConfirm: (reason: string, imageSharingConsent: boolean) => Promise<void>;
  onClose: () => void;
  onReload: () => void;
}) {
  const t = useTranslations("marketplace");
  const message = useApiErrorMessage();
  const busy = useRef(false);
  const requiresReason = action === "reject" || action === "suspend";
  // An avatar built from a photo can carry the seller's face, which is personal data. Listing it
  // shares that image with other users, so the seller consents to the sharing before review.
  const requiresSharingConsent = action === "submit";
  const [sharingConsent, setSharingConsent] = useState(false);
  const form = useForm({
    defaultValues: { reason: "" },
    resolver: zodResolver(
      z.object({ reason: requiresReason ? reasonSchema : z.string() }),
    ),
    reValidateMode: "onChange",
  });
  const invalid = Boolean(form.formState.errors.reason);
  const mutation = useMutation({
    mutationFn: ({ reason }: { reason: string }) =>
      onConfirm(reason, requiresSharingConsent && sharingConsent),
    onSuccess: onClose,
    retry: false,
  });
  const stale =
    readApiError(mutation.error).code === "MARKETPLACE_LISTING_STALE";
  function confirm(values: { reason: string }) {
    if (busy.current || stale) return;
    if (requiresSharingConsent && !sharingConsent) return;
    busy.current = true;
    mutation.mutate(values, {
      onSettled: () => {
        busy.current = false;
      },
    });
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
        onPointerDownOutside={(event) => {
          if (mutation.isPending) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (mutation.isPending) event.preventDefault();
        }}
      >
        <form
          className="space-y-5"
          noValidate
          onSubmit={(event) => void form.handleSubmit(confirm)(event)}
        >
          <DialogHeader>
            <DialogTitle>{t(`${action}Title`)}</DialogTitle>
            <DialogDescription>
              {targetName ? (
                <>
                  <span className="font-medium text-foreground [overflow-wrap:anywhere]">
                    {targetName}
                  </span>
                  {" — "}
                  {t(`${action}Hint`)}
                </>
              ) : (
                t(`${action}Hint`)
              )}
            </DialogDescription>
          </DialogHeader>
          {requiresReason && (
            <div className="space-y-2">
              <label
                htmlFor="listing-review-reason"
                className="text-sm font-medium"
              >
                {t("reason")}
              </label>
              <Textarea
                id="listing-review-reason"
                {...form.register("reason")}
                rows={5}
                disabled={mutation.isPending}
                aria-invalid={invalid}
                aria-describedby={invalid ? "reason-error" : undefined}
              />
              {invalid && (
                <p
                  id="reason-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {t("reasonRequired")}
                </p>
              )}
            </div>
          )}
          {requiresSharingConsent && (
            <section
              aria-labelledby="sharing-consent-title"
              className="space-y-3 rounded-xl border border-brand-primary/20 bg-brand-primary/5 p-4"
            >
              <div className="flex gap-3">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-primary/10 text-brand-primary-ink">
                  <ShieldCheck aria-hidden className="size-4" />
                </span>
                <div className="space-y-1">
                  <h3
                    id="sharing-consent-title"
                    className="text-sm font-semibold"
                  >
                    {t("sharingConsentTitle")}
                  </h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {t("sharingConsentBody")}
                  </p>
                </div>
              </div>
              <label
                htmlFor="listing-sharing-consent"
                className="flex cursor-pointer items-start gap-3 rounded-lg bg-background/70 p-3 text-sm leading-relaxed"
              >
                <Checkbox
                  id="listing-sharing-consent"
                  className="mt-0.5"
                  checked={sharingConsent}
                  onCheckedChange={(checked) =>
                    setSharingConsent(checked === true)
                  }
                  disabled={mutation.isPending}
                />
                <span>{t("sharingConsentConfirm")}</span>
              </label>
            </section>
          )}
          {mutation.isError && (
            <ErrorState
              variant="compact"
              title={stale ? t("staleTitle") : undefined}
              description={
                stale ? t("staleDescription") : message(mutation.error)
              }
              onRetry={
                stale
                  ? () => {
                      onReload();
                      onClose();
                    }
                  : undefined
              }
              retryLabel={t("reload")}
            />
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={mutation.isPending}
              onClick={onClose}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              variant={
                action === "delist" ||
                action === "suspend" ||
                action === "reject"
                  ? "destructive"
                  : "default"
              }
              className="min-h-11"
              disabled={
                mutation.isPending ||
                stale ||
                (requiresSharingConsent && !sharingConsent)
              }
              title={
                requiresSharingConsent && !sharingConsent
                  ? t("sharingConsentRequired")
                  : undefined
              }
              aria-busy={mutation.isPending}
            >
              {mutation.isPending && (
                <LoaderCircle
                  aria-hidden
                  className="size-4 motion-safe:animate-spin"
                />
              )}
              {mutation.isPending ? t("actionPending") : t(action)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function DiscardChangesDialog({
  open,
  onStay,
  onLeave,
}: {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
}) {
  const t = useTranslations("marketplace");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onStay();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("dirtyTitle")}</DialogTitle>
          <DialogDescription>{t("dirtyDescription")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={onStay}>
            {t("stay")}
          </Button>
          <Button variant="destructive" className="min-h-11" onClick={onLeave}>
            {t("leave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
