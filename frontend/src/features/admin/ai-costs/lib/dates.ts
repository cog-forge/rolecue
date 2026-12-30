import { formatDate } from "@/lib/i18n/formatters";

export const dayMs = 86_400_000;
export const utcDay = (value: string | number | Date) =>
  new Date(value).toISOString().slice(0, 10);
export const monthStart = (value: string | number | Date) =>
  utcDay(value).slice(0, 7) + "-01";

// A UTC instant matching the "Dates use UTC" filter notice and "Sent (UTC)" column.
export const utcTime = (value: string) => {
  const formatted = formatDate(value, "en", "calendarDayTime");
  return formatted ? `${formatted} UTC` : "";
};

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
