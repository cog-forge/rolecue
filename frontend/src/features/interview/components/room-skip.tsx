"use client";
import { SkipForward } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/**
 * "I don't know": passes the open question on purpose, after this confirmation. The caller pauses the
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
    <ConfirmDialog
      open={open}
      tone="warning"
      icon={SkipForward}
      title={t("title")}
      description={
        <>
          {t(followUp ? "followUp" : "description")}
          {discards && <> {t("discards")}</>}
        </>
      }
      cancelLabel={t("stay")}
      confirmLabel={t("confirm")}
      onCancel={() => onOpenChange(false)}
      onConfirm={disabled ? undefined : onConfirm}
    />
  );
}
