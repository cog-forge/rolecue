import { routes } from "@/config/routes";
import {
  applicationStatuses,
  type ApplicationStatus,
} from "../schemas/application-schema";

// The list filters live in the URL so reload, back and sharing keep them.
export const APPLICATION_PAGE_SIZE = 20;
export const SEARCH_MAX = 200;
// Go takes the offset as an int32, so the page stays within it.
const PAGE_MAX = Math.floor(2_147_483_647 / APPLICATION_PAGE_SIZE) + 1;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ApplicationStatusFilter = ApplicationStatus | "all";
export type ApplicationFilters = Readonly<{
  status: ApplicationStatusFilter;
  search: string;
  page: number;
  // Only the list across all postings narrows to one posting this way.
  posting: string | null;
  withInterview?: boolean;
}>;
export type SearchParams = Record<string, string | string[] | undefined>;

export const defaultApplicationFilters: ApplicationFilters = {
  status: "all",
  search: "",
  page: 1,
  posting: null,
};

export const interviewResultStatuses = [
  "interviewed",
  "approved",
  "rejected",
  "all",
] as const;

export const defaultInterviewResultFilters: ApplicationFilters = {
  ...defaultApplicationFilters,
  status: "interviewed",
  withInterview: true,
};

function single(value: string | string[] | undefined) {
  return typeof value === "string" ? value : null;
}

// Unknown or malformed values fall back to the default instead of failing the page.
export function parseApplicationFilters(
  params: SearchParams,
): ApplicationFilters {
  const status = single(params.status);
  const page = Number(single(params.page));
  const search = (single(params.q) ?? "").trim();
  const posting = single(params.posting) ?? single(params.postingId);
  return {
    status: applicationStatuses.find((value) => value === status) ?? "all",
    search: Array.from(search).length <= SEARCH_MAX ? search : "",
    page: Number.isInteger(page) && page > 0 && page <= PAGE_MAX ? page : 1,
    posting: posting && UUID.test(posting) ? posting.toLowerCase() : null,
  };
}

export function parseInterviewResultFilters(
  params: SearchParams,
): ApplicationFilters {
  return {
    ...parseApplicationFilters(params),
    status:
      interviewResultStatuses.find((value) => value === params.status) ??
      defaultInterviewResultFilters.status,
    withInterview: true,
  };
}

// URL query for the page; defaults are left out to keep links short.
export function applicationSearch(
  filters: ApplicationFilters,
  defaultStatus: ApplicationStatusFilter = "all",
) {
  const params = new URLSearchParams();
  if (filters.status !== defaultStatus) params.set("status", filters.status);
  if (filters.search) params.set("q", filters.search);
  if (filters.posting) params.set("posting", filters.posting);
  if (filters.page > 1) params.set("page", String(filters.page));
  const query = params.toString();
  return query ? `?${query}` : "";
}

// The Application open in the review panel. It is kept apart from the filters, so changing a filter
// drops it and the panel moves to the first CV that still matches.
export function parseSelectedApplication(value: string | null) {
  return value && UUID.test(value) ? value.toLowerCase() : null;
}

// The review inbox with the given filters and one Application selected.
export function inboxHref(filters: ApplicationFilters, applicationId: string) {
  const search = applicationSearch(filters);
  return `${routes.recruiter.applications}${search}${search ? "&" : "?"}application=${encodeURIComponent(applicationId)}`;
}

export function interviewResultsHref(filters = defaultInterviewResultFilters) {
  return `${routes.recruiter.interviewResults}${applicationSearch(filters, "interviewed")}`;
}

export function interviewResultHref(
  postingId: string,
  applicationId: string,
  filters = defaultInterviewResultFilters,
) {
  return `${routes.recruiter.interviewResult(postingId, applicationId)}${applicationSearch(filters, "interviewed")}`;
}

// The request query. The posting filter is sent only when the caller asks for it, because the list
// of one posting takes its posting from the path.
export function applicationApiParams(
  filters: ApplicationFilters,
  withPosting: boolean,
) {
  const params: Record<string, string | number> = {
    limit: APPLICATION_PAGE_SIZE,
    offset: (filters.page - 1) * APPLICATION_PAGE_SIZE,
  };
  if (filters.status !== "all") params.status = filters.status;
  if (filters.search) params.q = filters.search;
  if (filters.withInterview) params.with_interview = "true";
  if (withPosting && filters.posting) params.job_posting_id = filters.posting;
  return params;
}
