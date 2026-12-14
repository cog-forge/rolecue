"use client";
import { useTranslations } from "next-intl";

const TAIL = 240;

/** What the browser hears while the Candidate speaks (KAN-418). Not the answer: the draft is. */
export function RoomLiveCaption({ text }: { text: string }) {
  const t = useTranslations("candidate.interviewRoom.liveCaption");
  return (
    // Not live for screen readers: interim words change constantly; the draft is what gets announced.
    <section
      aria-label={t("label")}
      aria-live="off"
      className="max-w-full basis-full px-2 text-center text-sm text-white"
    >
      <p className="text-xs font-medium text-white/75">{t("label")}</p>
      <p>{text.length > TAIL ? `…${text.slice(-TAIL)}` : text}</p>
      <p className="text-xs text-white/75">{t("note")}</p>
    </section>
  );
}
