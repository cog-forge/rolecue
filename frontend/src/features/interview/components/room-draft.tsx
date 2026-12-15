"use client";
import { Check, Plus, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";

const secondary =
  "h-11 cursor-pointer rounded-xl text-(--rolecue-on-dark)/85 hover:bg-white/12 hover:text-(--rolecue-on-dark)";

/** What speech-to-text heard, for the Candidate to confirm, record again or add to. */
export function RoomDraft({
  transcript,
  lowConfidence,
  canAddMore,
  disabled,
  onConfirm,
  onReplace,
  onAppend,
}: {
  transcript: string;
  lowConfidence: boolean;
  canAddMore: boolean;
  disabled: boolean;
  onConfirm: () => void;
  onReplace: () => void;
  onAppend: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom.draft");
  return (
    <section
      aria-label={t("title")}
      // The whole first row of the toolbar, so the controls stay together on the row under it.
      className="order-first flex w-full basis-full flex-col items-center gap-2 px-2 pt-1"
    >
      <p className="text-xs font-medium text-(--rolecue-on-dark-muted)">
        {t("title")}
      </p>
      <p className="max-h-24 w-full max-w-xl overflow-y-auto text-center text-sm leading-relaxed text-(--rolecue-on-dark)">
        {transcript}
      </p>
      {lowConfidence && (
        <p
          role="status"
          className="text-center text-sm text-(--rolecue-on-dark-muted)"
        >
          {t("checkOrRetake")}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1">
        <Toolbar.Button asChild>
          <Button
            type="button"
            className="h-11 cursor-pointer rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={disabled}
            onClick={onConfirm}
          >
            <Check aria-hidden />
            {t("confirm")}
          </Button>
        </Toolbar.Button>
        <Toolbar.Button asChild>
          <Button
            type="button"
            variant="ghost"
            className={secondary}
            disabled={disabled}
            onClick={onReplace}
          >
            <RotateCcw aria-hidden />
            {t("replace")}
          </Button>
        </Toolbar.Button>
        <Toolbar.Button asChild>
          <Button
            type="button"
            variant="ghost"
            className={secondary}
            disabled={disabled || !canAddMore}
            onClick={onAppend}
          >
            <Plus aria-hidden />
            {t("append")}
          </Button>
        </Toolbar.Button>
      </div>
    </section>
  );
}
