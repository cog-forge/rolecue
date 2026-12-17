"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { LoaderCircle, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { withdrawPosting } from "../api/job-postings";
import type { JobPosting } from "../schemas/job-posting-schema";

/** Takes a submitted posting back out of the Admin queue, after a confirmation. */
export function WithdrawSubmission({
  postingId,
  onWithdrawn,
  onRefused,
}: {
  postingId: string;
  onWithdrawn: (posting: JobPosting) => void;
  /** The API refused: the Admin may have decided meanwhile, so the page should read the posting again. */
  onRefused: () => void;
}) {
  const t = useTranslations("recruiter.postings.detail.withdraw");
  const tCommon = useTranslations("common");
  const errorMessage = useApiErrorMessage();
  const [open, setOpen] = useState(false);
  const withdraw = useMutation({
    mutationFn: () => withdrawPosting(postingId),
    retry: false,
    onSuccess: (posting) => {
      setOpen(false);
      onWithdrawn(posting);
    },
    onError: onRefused,
  });

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="w-full shrink-0 cursor-pointer gap-1.5 rounded-full border-amber-500/50 bg-background font-semibold text-amber-800 hover:bg-amber-500/10 sm:w-auto dark:text-amber-300"
        onClick={() => {
          withdraw.reset();
          setOpen(true);
        }}
      >
        <Undo2 className="size-4" aria-hidden />
        {t("action")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && withdraw.isPending) return;
          setOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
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
              className="h-11 cursor-pointer"
              disabled={withdraw.isPending}
              onClick={() => setOpen(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="button"
              className="h-11 cursor-pointer bg-amber-600 text-white hover:bg-amber-700"
              disabled={withdraw.isPending}
              aria-busy={withdraw.isPending}
              onClick={() => withdraw.mutate()}
            >
              {withdraw.isPending && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
