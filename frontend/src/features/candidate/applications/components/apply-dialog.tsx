"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleCheck } from "lucide-react";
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
import type { CreatedApplication } from "../schemas/candidate-application-schema";
import { applicationHref } from "../utils/application-links";
import { CvApplyForm } from "./cv-apply-form";
import { HiringSteps } from "./hiring-steps";

export type ApplyPosting = {
  id: string;
  title: string;
  company_name: string | null;
  location: string | null;
  interview_window_hours: number;
};

// Applying happens in a dialog over the posting: send the CV, then see what happens next. The
// dialog cannot be dismissed while the upload runs.
export function ApplyDialog({
  posting,
  open,
  onOpenChange,
}: {
  posting: ApplyPosting;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("candidate.applications.apply");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedApplication | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[90dvh] min-h-[24rem] w-[min(32rem,92vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        {created ? (
          <>
            <DialogHeader className="border-b px-6 py-4 pr-14">
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)">
                  <CircleCheck className="size-5" aria-hidden />
                </span>
                <DialogTitle>{t("sentTitle")}</DialogTitle>
              </div>
              <DialogDescription>
                {t("sentBody", { title: posting.title })}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
              <HiringSteps
                current={0}
                windowHours={posting.interview_window_hours}
                className="rounded-2xl bg-card p-4 shadow-card ring-1 ring-border/70"
              />
            </div>
            <DialogFooter className="m-0 shrink-0 gap-2 px-6 sm:justify-between">
              <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={() => onOpenChange(false)}
              >
                {t("keepBrowsing")}
              </Button>
              <Button asChild className="h-11">
                <Link href={applicationHref(created.id)}>{t("viewMine")}</Link>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader className="border-b px-6 py-4 pr-14">
              <DialogTitle>{t("title", { title: posting.title })}</DialogTitle>
              <DialogDescription>
                {t("terms", { hours: posting.interview_window_hours })}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
              <CvApplyForm
                postingId={posting.id}
                onApplied={setCreated}
                onBusyChange={setBusy}
              />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
