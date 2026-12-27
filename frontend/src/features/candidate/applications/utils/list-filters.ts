import { routes } from "@/config/routes";
import {
  candidateApplicationStatusSchema,
  type CandidateApplicationStatus,
} from "../schemas/candidate-application-schema";

export const APPLICATION_STATUSES = candidateApplicationStatusSchema.options;
export const APPLICATION_SORTS = [
  "recent",
  "oldest",
  "updated_desc",
  "updated_asc",
] as const;
export type ApplicationSort = (typeof APPLICATION_SORTS)[number];

export type ApplicationListFilters = {
  statuses: CandidateApplicationStatus[];
  sort: ApplicationSort;
};

// The URL holds the filters, so reload, back and a shared link keep them. Unknown values are ignored.
export function filtersFrom(params: {
  getAll: (name: string) => string[];
  get: (name: string) => string | null;
}): ApplicationListFilters {
  const wanted = params.getAll("status");
  const sort = params.get("sort");
  const statuses = APPLICATION_STATUSES.filter((status) =>
    wanted.includes(status),
  );
  return {
    // The screen shows one status or all of them; an older link with several falls back to all.
    statuses: statuses.length === 1 ? statuses : [],
    sort: APPLICATION_SORTS.find((value) => value === sort) ?? "recent",
  };
}

export function applicationsHref(
  filters: ApplicationListFilters,
  page?: number,
) {
  const query = new URLSearchParams();
  for (const status of filters.statuses) query.append("status", status);
  if (filters.sort !== "recent") query.set("sort", filters.sort);
  if (page !== undefined) query.set("page", String(page));
  const text = query.toString();
  return text ? `${routes.applications}?${text}` : routes.applications;
}
