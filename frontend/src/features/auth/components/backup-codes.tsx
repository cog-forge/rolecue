"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyButton } from "./copy-button";

// The codes are shown once, so Escape or the close button must not drop them by accident.
export function UnsavedCodesDialog({
  open,
  onKeep,
  onClose,
}: {
  open: boolean;
  onKeep: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("auth.security.backupCodes");
  return (
    <ConfirmDialog
      open={open}
      tone="warning"
      title={t("unsavedTitle")}
      description={t("unsavedDescription")}
      cancelLabel={t("unsavedKeep")}
      confirmLabel={t("unsavedClose")}
      onCancel={onKeep}
      onConfirm={onClose}
    />
  );
}

export function BackupCodes({
  codes,
  saved,
  onSavedChange,
  onDone,
}: {
  codes: readonly string[];
  saved: boolean;
  onSavedChange: (saved: boolean) => void;
  onDone: () => void;
}) {
  const t = useTranslations("auth.security.backupCodes");
  const [message, setMessage] = useState("");
  function download() {
    const url = URL.createObjectURL(
      new Blob([t("fileHeader") + "\n\n" + codes.join("\n")], {
        type: "text/plain",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "rolecue-backup-codes.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setMessage(t("downloaded"));
  }
  return (
    <div className="space-y-4">
      <ul
        aria-label={t("list")}
        className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-muted px-4 py-3.5 font-mono text-xs tracking-wider tabular-nums sm:gap-x-6 sm:px-5 sm:py-4 sm:text-sm"
      >
        {codes.map((code) => (
          <li key={code} className="wrap-anywhere">
            {code}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <CopyButton value={codes.join("\n")} label={t("copy")}>
          {t("copy")}
        </CopyButton>
        <Button variant="outline" className="min-h-11" onClick={download}>
          <Download aria-hidden />
          {t("download")}
        </Button>
      </div>
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
      <div className="flex min-h-11 items-center gap-3">
        <Checkbox
          id="backup-codes-saved"
          checked={saved}
          onCheckedChange={(checked) => onSavedChange(checked === true)}
        />
        <label htmlFor="backup-codes-saved" className="cursor-pointer text-sm">
          {t("saved")}
        </label>
      </div>
      <Button className="min-h-11 w-full" disabled={!saved} onClick={onDone}>
        {t("done")}
      </Button>
    </div>
  );
}
