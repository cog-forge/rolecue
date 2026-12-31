"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { gooeyToast } from "@/components/ui/goey-toaster";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  candidateApplicationKeys,
  withdrawApplication,
} from "../api/applications";
import type { CandidateApplication } from "../schemas/candidate-application-schema";

// The Candidate's way out before a decision. It cannot be undone, so it is read back first.
export function WithdrawApplication({
  application,
}: {
  application: CandidateApplication;
}) {
  const t = useTranslations("candidate.applications.withdraw");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const withdraw = useMutation({
    mutationFn: () => withdrawApplication(application.id),
    retry: false,
    onSuccess: () => {
      setOpen(false);
      gooeyToast.success(t("done"));
      void cache.invalidateQueries({
        queryKey: candidateApplicationKeys.all(user.id),
      });
    },
  });
  if (
    application.status !== "pending" &&
    application.status !== "interview_eligible" &&
    application.status !== "interviewed"
  )
    return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 text-destructive"
        onClick={() => {
          withdraw.reset();
          setOpen(true);
        }}
      >
        {t("action")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{t("body")}</DialogDescription>
          </DialogHeader>
          {withdraw.isError && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(withdraw.error, t("failed"))}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => setOpen(false)}
            >
              {t("keep")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="min-h-11"
              disabled={withdraw.isPending}
              onClick={() => withdraw.mutate()}
            >
              {t("action")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
