"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, CopyCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ParsedDuplicateConflict } from "../api/reusable-bank";

export function DuplicateConflictDialog({
  conflict,
  draftContent,
  draftAnswer,
  draftTags,
  busy,
  onClose,
  onReplaceExisting,
  onSaveAnyway,
}: {
  conflict: ParsedDuplicateConflict | null;
  draftContent: string;
  draftAnswer: string;
  draftTags: string[];
  busy: boolean;
  onClose: () => void;
  onReplaceExisting: () => void;
  onSaveAnyway: () => void;
}) {
  const t = useTranslations("recruiter.reusableBank.conflict");
  if (!conflict) return null;

  const isExact = conflict.code === "QUESTION_BANK_DUPLICATE_ACTIVE";
  const pct = Math.round(conflict.details.similarity_score * 100);
  const existing = conflict.details.existing;

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto p-6 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isExact ? (
              <CopyCheck className="size-5 text-destructive" aria-hidden />
            ) : (
              <AlertTriangle className="size-5 text-amber-500" aria-hidden />
            )}
            {isExact ? t("exactTitle") : t("similarTitle", { percent: pct })}
          </DialogTitle>
          <DialogDescription>
            {isExact ? t("exactDescription") : t("similarDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border bg-muted/30 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("existingLabel")}
              </span>
              <Badge variant="secondary">{pct}%</Badge>
            </div>
            <p className="text-sm leading-relaxed font-medium text-foreground">
              {existing.content}
            </p>
            {existing.expected_answer && (
              <div className="space-y-1 border-t pt-2">
                <span className="text-xs text-muted-foreground">
                  {t("referenceAnswer")}
                </span>
                <p className="line-clamp-4 text-xs text-muted-foreground">
                  {existing.expected_answer}
                </p>
              </div>
            )}
            {existing.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {existing.tags.map((tag) => (
                  <Badge key={tag} variant="outline" className="text-xs">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-lg border p-4">
            <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("newLabel")}
            </span>
            <p className="text-sm leading-relaxed font-medium text-foreground">
              {draftContent}
            </p>
            {draftAnswer.trim() && (
              <div className="space-y-1 border-t pt-2">
                <span className="text-xs text-muted-foreground">
                  {t("referenceAnswer")}
                </span>
                <p className="line-clamp-4 text-xs text-muted-foreground">
                  {draftAnswer.trim()}
                </p>
              </div>
            )}
            {draftTags.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {draftTags.map((tag) => (
                  <Badge key={tag} variant="outline" className="text-xs">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="flex flex-wrap gap-2 sm:justify-between">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("cancel")}
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={isExact ? "default" : "outline"}
              disabled={busy}
              onClick={onReplaceExisting}
            >
              {t("replaceExisting")}
            </Button>
            {!isExact && (
              <Button disabled={busy} onClick={onSaveAnyway}>
                {t("saveAnyway")}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
