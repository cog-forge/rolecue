import { routes } from "@/config/routes";
import { ANY_TIME, dayStart, type DateRange } from "@/lib/date-range";
import type { ReportType } from "@/features/report/schemas/report-schema";

export type HistoryTypeFilter = ReportType | "all";

export interface HistoryFilters {
  type: ReportType | undefined;
  /** When the interview started. Leave it out for all time. */
  range?: DateRange;
  page: number;
}

export const historyTypeFilters: readonly HistoryTypeFilter[] = [
  "all",
  "practice",
  "recruitment",
];

// Anything not a known type or a positive whole page number falls back to "all" and page 1.
export function parseHistoryFilters(params: URLSearchParams): HistoryFilters {
  const type = params.get("type");
  const page = Number(params.get("page"));
  const day = (name: string) => {
    const value = params.get(name);
    return dayStart(value) ? value : null;
  };
  const from = day("from");
  const to = day("to");
  return {
    // A range that ends before it starts would match nothing, so it counts as none.
    range: from && to && from > to ? ANY_TIME : { from, to },
    type: type === "practice" || type === "recruitment" ? type : undefined,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

export function historyHref(filters: HistoryFilters) {
  const search = new URLSearchParams();
  if (filters.type) search.set("type", filters.type);
  if (filters.range?.from) search.set("from", filters.range.from);
  if (filters.range?.to) search.set("to", filters.range.to);
  if (filters.page > 1) search.set("page", String(filters.page));
  const query = search.toString();
  return query ? `${routes.history}?${query}` : routes.history;
}
