"use client";
import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

/** Whole minutes left of the interview window when that is less than the interview's time limit. */
export function shortWindowMinutes(
  deadline: string | null | undefined,
  durationMinutes: number | null | undefined,
  now: number,
): number | null {
  if (!deadline || !durationMinutes) return null;
  const left = Date.parse(deadline) - now;
  if (left <= 0 || left >= durationMinutes * 60_000) return null;
  return Math.max(1, Math.floor(left / 60_000));
}

/** The interview cannot run past its window, so a late start gets less than the full time limit. */
export function ShortWindowNotice({
  deadline,
  durationMinutes,
  now,
}: {
  deadline: string | null | undefined;
  durationMinutes: number | null | undefined;
  now: number;
}) {
  const t = useTranslations("candidate.applications.detail");
  const minutes = shortWindowMinutes(deadline, durationMinutes, now);
  if (minutes === null) return null;
  return (
    <div
      role="status"
      data-testid="short-window-notice"
      className="flex items-start gap-2.5 rounded-xl border border-tone-sun/25 bg-tone-sun-soft p-3.5 text-sm text-tone-sun"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p>{t("shortWindow", { minutes, duration: durationMinutes ?? 0 })}</p>
    </div>
  );
}
