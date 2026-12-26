"use client";
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { CONSENT_VERSION } from "../recording/recording-consent";

const parts = ["recording", "ai", "analysis"] as const;

/**
 * What a Candidate agrees to for a recorded interview, one box for each purpose. The consent counts only while
 * every box is ticked. Asked before the interview, and again in the room when the upload finds no consent.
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
  const id = useId();
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const accepted = ticked.length === parts.length;
  const change = (part: string, checked: boolean) => {
    const next = ticked.filter((other) => other !== part);
    if (checked) next.push(part);
    setTicked(next);
    const now = next.length === parts.length;
    if (now !== accepted) onChange?.(now);
  };
  const muted = cn(
    "pl-7 text-xs",
    inRoom ? "text-white/75" : "text-muted-foreground",
  );
  return (
    <div
      role="group"
      aria-label={t("label")}
      aria-describedby={`${id}-version`}
      className={cn(
        "space-y-3 text-sm",
        !inRoom && "rounded-lg border border-rolecue-brand/40 p-4",
      )}
    >
      {!inRoom && <p className="font-medium">{t("title")}</p>}
      {parts.map((part) => (
        <div key={part} className="flex items-start gap-3">
          <Checkbox
            id={`${id}-${part}`}
            checked={ticked.includes(part)}
            onCheckedChange={(checked) => change(part, checked === true)}
            className={cn("mt-1", inRoom && "border-white/60")}
          />
          <label htmlFor={`${id}-${part}`} className="cursor-pointer leading-6">
            {t(part)}
          </label>
        </div>
      ))}
      <p id={`${id}-version`} className={muted}>
        {t("version", { version: CONSENT_VERSION })}
      </p>
      {!inRoom && !accepted && (
        <p role="status" className={muted}>
          {t("declined")}
        </p>
      )}
    </div>
  );
}
