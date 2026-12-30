"use client";
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const sections = ["recorded", "seenBy", "aiUse", "retention"] as const;

/**
 * What a Candidate agrees to for a recorded interview: one box, with the full policy in a popup so the
 * microphone and camera checks are not lost. Asked before the interview, and again in the room when the
 * upload finds no consent.
 */
export function RecordingConsentBoxes({
  onChange,
  inRoom = false,
}: {
  onChange?: (accepted: boolean) => void;
  /** On the dark room, after the interview: the upload panel already says why it asks. */
  inRoom?: boolean;
}) {
  const t = useTranslations(
    "candidate.interviewRoom.recording.preflight.consent",
  );
  const tCommon = useTranslations("common");
  const id = useId();
  const [accepted, setAccepted] = useState(false);
  const [reading, setReading] = useState(false);
  return (
    <div role="group" aria-label={t("label")} className="space-y-3 text-sm">
      <p className={inRoom ? "text-white/75" : "text-muted-foreground"}>
        {t("summary")}
      </p>
      <div className="flex items-start gap-3">
        <Checkbox
          id={id}
          checked={accepted}
          onCheckedChange={(checked) => {
            setAccepted(checked === true);
            onChange?.(checked === true);
          }}
          className={cn("mt-1", inRoom && "border-white/60")}
        />
        {/* The link is a button, so pressing it opens the policy without ticking the box. */}
        <label htmlFor={id} className="cursor-pointer leading-6">
          {t.rich("agree", {
            policy: (chunks) => (
              <button
                type="button"
                onClick={() => setReading(true)}
                className={cn(
                  "cursor-pointer rounded-sm font-semibold underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  inRoom ? "text-white" : "text-brand-primary-ink",
                )}
              >
                {chunks}
              </button>
            ),
          })}
        </label>
      </div>
      <Dialog open={reading} onOpenChange={setReading}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("policy.title")}</DialogTitle>
            <DialogDescription>{t("summary")}</DialogDescription>
          </DialogHeader>
          <dl className="space-y-3 text-sm leading-relaxed">
            {sections.map((section) => (
              <div key={section}>
                <dt className="font-semibold">
                  {t(`policy.${section}.heading`)}
                </dt>
                <dd className="text-muted-foreground">
                  {t(`policy.${section}.text`)}
                </dd>
              </div>
            ))}
          </dl>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" className="min-h-11">
                {tCommon("close")}
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
