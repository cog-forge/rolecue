"use client";
import { Check, Plus, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";

const secondary =
  "h-11 rounded-xl text-white/85 hover:bg-white/12 hover:text-white";

/** What speech-to-text heard, for the Candidate to confirm, record again or add to. */
export function RoomDraft({
  transcript,
  lowConfidence,
  retakesLeft,
  canAddMore,
  disabled,
  onConfirm,
  onReplace,
  onAppend,
}: {
  transcript: string;
  lowConfidence: boolean;
  retakesLeft: number;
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
      <p className="text-[11px] font-medium text-white/60">{t("title")}</p>
      <p className="max-h-24 w-full max-w-xl overflow-y-auto text-center text-sm leading-relaxed text-white">
        {transcript}
      </p>
      {lowConfidence && (
        <p role="status" className="text-center text-sm text-white/85">
          {t(retakesLeft > 0 ? "checkOrRetake" : "checkBeforeConfirming")}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1">
        <Toolbar.Button asChild>
          <Button
            type="button"
            className="h-11 rounded-xl bg-white text-neutral-950 hover:bg-white/90"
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
            disabled={disabled || retakesLeft === 0}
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
            disabled={disabled || retakesLeft === 0 || !canAddMore}
            onClick={onAppend}
          >
            <Plus aria-hidden />
            {t("append")}
          </Button>
        </Toolbar.Button>
      </div>
      <p className="text-[11px] text-white/60">
        {t("left", { count: retakesLeft })}
      </p>
    </section>
  );
}
