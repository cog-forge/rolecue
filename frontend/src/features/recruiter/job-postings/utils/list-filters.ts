import {
  postingStatuses,
  type PostingStatus,
} from "../schemas/job-posting-schema";

// The list filters live in the URL so reload, back and sharing keep them.
export const LIST_PAGE_SIZE = 20;
export const SEARCH_MAX = 200;
// Go takes the offset as an int32, so the page stays within it.
const PAGE_MAX = Math.floor(2_147_483_647 / LIST_PAGE_SIZE) + 1;
export const postingSorts = [
  "updated_desc",
  "updated_asc",
  "created_desc",
  "created_asc",
  "title_asc",
  "title_desc",
] as const;
export type PostingSort = (typeof postingSorts)[number];
export const DEFAULT_SORT: PostingSort = "updated_desc";
export type ListStatus =
  PostingStatus | "all" | "approved" | "draft" | "withdrawn";
export type ListFilters = Readonly<{
  status: ListStatus;
  search: string;
  sort: PostingSort;
  page: number;
}>;
export type SearchParams = Record<string, string | string[] | undefined>;

export const defaultListFilters: ListFilters = {
  status: "all",
  search: "",
  sort: DEFAULT_SORT,
  page: 1,
};

function single(value: string | string[] | undefined) {
  return typeof value === "string" ? value : null;
}

// Unknown or malformed values fall back to the default instead of failing the page.
export function parseListFilters(params: SearchParams): ListFilters {
  const status = single(params.status);
  const page = Number(single(params.page));
  const search = (single(params.q) ?? "").trim();
  const sort = single(params.sort);
  const normalizedStatus = status === "preparing" ? "draft" : status;
  return {
    status:
      normalizedStatus === "approved" ||
      normalizedStatus === "draft" ||
      normalizedStatus === "withdrawn" ||
      postingStatuses.includes(normalizedStatus as PostingStatus)
        ? (normalizedStatus as ListStatus)
        : "all",
    search: Array.from(search).length <= SEARCH_MAX ? search : "",
    sort: (postingSorts as readonly string[]).includes(sort ?? "")
      ? (sort as PostingSort)
      : DEFAULT_SORT,
    page: Number.isInteger(page) && page > 0 && page <= PAGE_MAX ? page : 1,
  };
}

// URL query for the list page; defaults are left out to keep links short.
export function listSearch(filters: ListFilters) {
  const params = new URLSearchParams();
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.search) params.set("q", filters.search);
  if (filters.sort !== DEFAULT_SORT) params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function listApiParams(filters: ListFilters) {
  const params: Record<string, string | number> = {
    limit: LIST_PAGE_SIZE,
    offset: (filters.page - 1) * LIST_PAGE_SIZE,
  };
  if (filters.status !== "all") params.status = filters.status;
  if (filters.status === "approved" || filters.status === "open") {
    params.status = "open";
    params.funded = filters.status === "open" ? "true" : "false";
  }
  if (filters.status === "draft" || filters.status === "pending") {
    params.status = "pending";
    params.review_submitted = filters.status === "pending" ? "true" : "false";
  }
  // Withdrawn drafts have their own filter, so "Draft" leaves them out.
  if (filters.status === "draft") params.withdrawn = "false";
  // Withdrawn drafts are a subset of drafts: the Recruiter pulled them back from review.
  if (filters.status === "withdrawn") {
    params.status = "pending";
    params.review_submitted = "false";
    params.withdrawn = "true";
  }
  if (filters.search) params.search = filters.search;
  if (filters.sort !== DEFAULT_SORT) params.sort = filters.sort;
  return params;
}
