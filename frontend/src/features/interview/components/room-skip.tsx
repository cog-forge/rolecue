"use client";
import { SkipForward } from "lucide-react";
import { useTranslations } from "next-intl";
import { Toolbar } from "radix-ui";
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

/**
 * "I don't know": passes the open question on purpose, after a confirmation. The caller pauses the
 * recording while the dialog is open and drops it on confirm.
 */
export function RoomSkip({
  open,
  followUp,
  discards,
  disabled,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  followUp: boolean;
  /** There is a recording or a draft that skipping throws away. */
  discards: boolean;
  disabled: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom.skip");
  return (
    <>
      <Toolbar.Button asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-11 min-w-11 cursor-pointer rounded-xl text-(--rolecue-on-dark)/85 hover:bg-white/12 hover:text-(--rolecue-on-dark)"
          disabled={disabled}
          aria-haspopup="dialog"
          onClick={() => onOpenChange(true)}
        >
          <SkipForward aria-hidden />
          <span className="max-sm:sr-only">{t("action")}</span>
        </Button>
      </Toolbar.Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>
              {t(followUp ? "followUp" : "description")}
            </DialogDescription>
          </DialogHeader>
          {discards && (
            <p className="text-sm text-muted-foreground">{t("discards")}</p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t("stay")}</Button>
            </DialogClose>
            <Button onClick={onConfirm} disabled={disabled}>
              {t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
