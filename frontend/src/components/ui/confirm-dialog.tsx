"use client";

import type { ComponentType, ReactNode } from "react";
import { AlertTriangle, CircleHelp, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Tone = "danger" | "warning" | "primary";

const chip: Record<Tone, string> = {
  danger: "bg-destructive/15 text-destructive",
  warning: "bg-tone-sun-soft text-tone-sun",
  primary: "bg-brand-primary/15 text-brand-primary-ink",
};

/**
 * One small confirmation popup for the whole product: an icon chip, a title, one or two lines of text and
 * the buttons at the end. `children` adds a middle choice between Cancel and the confirm button.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  icon: Icon,
  tone = "danger",
  cancelLabel,
  confirmLabel,
  pendingLabel,
  pending = false,
  confirmDisabled = false,
  error = null,
  onCancel,
  onConfirm,
  body,
  children,
  overlayClassName,
  contentClassName,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  tone?: Tone;
  cancelLabel: string;
  confirmLabel?: string;
  pendingLabel?: string;
  pending?: boolean;
  confirmDisabled?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm?: () => void;
  /** Extra content between the text and the buttons, for example a short summary. */
  body?: ReactNode;
  children?: ReactNode;
  overlayClassName?: string;
  contentClassName?: string;
}) {
  const Glyph = Icon ?? (tone === "primary" ? CircleHelp : AlertTriangle);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onCancel();
      }}
    >
      <DialogContent
        overlayClassName={overlayClassName}
        className={cn("sm:max-w-md", contentClassName)}
      >
        <DialogHeader className="flex-row items-start gap-3 pr-8">
          <span
            className={cn(
              "grid size-10 shrink-0 place-items-center rounded-full",
              chip[tone],
            )}
          >
            <Glyph className="size-5" aria-hidden />
          </span>
          <div className="grid min-w-0 gap-1.5">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
        </DialogHeader>
        {body}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-10 cursor-pointer"
            disabled={pending}
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          {children}
          {confirmLabel && (
            <Button
              type="button"
              variant={tone === "danger" ? "destructive" : "default"}
              className="h-10 cursor-pointer"
              disabled={pending || confirmDisabled}
              aria-busy={pending}
              onClick={onConfirm}
            >
              {pending && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {pending && pendingLabel ? pendingLabel : confirmLabel}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
