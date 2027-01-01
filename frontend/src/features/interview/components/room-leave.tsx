"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowUpRight, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { routes } from "@/config/routes";
import { usePracticePriceState } from "@/features/interview-setup/api/practice-price";

const leaveButton =
  "h-10 cursor-pointer rounded-full border border-white/15 bg-(--rolecue-surface-dark-raised)/70 px-4 text-xs text-(--rolecue-on-dark) shadow-lg backdrop-blur-xl hover:bg-(--rolecue-surface-dark-raised)/90 hover:text-(--rolecue-on-dark)";

/**
 * The room's Leave. There is no pause: leaving ends the interview (decision 2026-11-03). While the
 * session can still be ended, Leave asks for confirmation and explains what happens, then submits at
 * once; the room shows "submitting…" and opens the report. Once the session has ended (or the room can
 * no longer run it), Leave is a plain link back to the history.
 */
export function RoomLeave({
  live,
  sessionType,
  userId,
  exitHref = routes.history,
  submitting,
  onLeave,
  unsent = false,
  onSendUnsent,
}: {
  /** An answer was heard and transcribed but not sent: leaving would lose it. */
  unsent?: boolean;
  /** Sends that answer; false when it cannot be sent now. */
  onSendUnsent?: () => boolean;
  /** The session can still be ended from this room. */
  live: boolean;
  sessionType: "practice" | "recruitment" | null;
  /** The signed-in Candidate, whose practice price says whether there are coins not to refund. */
  userId: string;
  exitHref?: string;
  submitting: boolean;
  onLeave: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom");
  const [open, setOpen] = useState(false);
  // "Send and leave" waits until the answer is stored before ending the interview.
  const leaveWhenSent = useRef(false);
  useEffect(() => {
    if (unsent || !leaveWhenSent.current) return;
    leaveWhenSent.current = false;
    onLeave();
  }, [unsent, onLeave]);
  // The session does not record what it was charged, so the dialog reads this Candidate's practice price
  // when it opens: an account an Admin priced at 0 is not told its coins are not refunded (U24). Until the
  // price is known the line is left out rather than shown and taken back; a failed read keeps it.
  const price = usePracticePriceState({
    userId,
    enabled: open && sessionType === "practice",
  });
  const practicePaid = price.settled && price.coins > 0;
  if (!live)
    return (
      <Button asChild variant="ghost" className={leaveButton}>
        <Link href={exitHref}>
          {t("leave")}
          <ArrowUpRight aria-hidden className="size-3.5" />
        </Link>
      </Button>
    );
  return (
    <>
      <Button
        variant="ghost"
        className={leaveButton}
        disabled={submitting}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {submitting ? (
          <LoaderCircle
            aria-hidden
            className="size-3.5 motion-safe:animate-spin"
          />
        ) : null}
        {submitting ? t("leaveDialog.submitting") : t("leave")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {t("leaveDialog.title")}
            </DialogTitle>
            <DialogDescription>
              {t("leaveDialog.description")}
            </DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
            <li>{t("leaveDialog.answers")}</li>
            {sessionType === "practice" && practicePaid && (
              <li>{t("leaveDialog.practice")}</li>
            )}
            {sessionType === "recruitment" && (
              <li>{t("leaveDialog.recruitment")}</li>
            )}
          </ul>
          {unsent && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {t("leaveDialog.unsent")}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t("leaveDialog.stay")}</Button>
            </DialogClose>
            <Button
              variant="destructive"
              className="cursor-pointer"
              disabled={submitting}
              onClick={() => {
                setOpen(false);
                onLeave();
              }}
            >
              {t("leaveDialog.confirm")}
            </Button>
            {unsent && onSendUnsent && (
              <Button
                className="cursor-pointer"
                disabled={submitting}
                onClick={() => {
                  leaveWhenSent.current = onSendUnsent();
                  setOpen(false);
                }}
              >
                {t("leaveDialog.sendAndLeave")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
