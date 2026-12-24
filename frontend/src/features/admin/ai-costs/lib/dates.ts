import { formatDate } from "@/lib/i18n/formatters";

export const dayMs = 86_400_000;
export const utcDay = (value: string | number | Date) =>
  new Date(value).toISOString().slice(0, 10);
export const monthStart = (value: string | number | Date) =>
  utcDay(value).slice(0, 7) + "-01";

// A moment in the viewer's time zone, named ("Dec 1, 2026, 4:33 AM GMT+7"). Spend days stay UTC days.
export const utcTime = (value: string) => formatDate(value, "en", "moment");

export const dateTick = (value: string) =>
  formatDate(value, "en", "utcShortDate");

export function durationLabel(seconds: number) {
  if (seconds < 60) return "Less than a minute";
  const minutes = Math.floor(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainder = minutes % 60;
  return [
    days && `${days}d`,
    hours && `${hours}h`,
    !days && remainder && `${remainder}m`,
  ]
    .filter(Boolean)
    .join(" ");
}
