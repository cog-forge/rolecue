import { routes } from "@/config/routes";
import { findPlace } from "@/features/locations/places";
import { salaryCurrencies, type SalaryCurrency } from "@/lib/salary/currency";

// The board filters live in the URL so reload, back and sharing keep them.
export const BOARD_PAGE_SIZE = 20;
// Go rejects a filter longer than 200 characters.
export const FILTER_MAX = 200;
// Go takes the offset as an int32, so the page stays within it.
const PAGE_MAX = Math.floor(2_147_483_647 / BOARD_PAGE_SIZE) + 1;

export const BOARD_LEVELS = [
  "intern",
  "junior",
  "mid",
  "senior",
  "lead",
] as const;
export type BoardLevel = (typeof BOARD_LEVELS)[number] | "";

export const BOARD_EMPLOYMENT_TYPES = [
  "Full-time",
  "Part-time",
  "Freelance",
] as const;

export const BOARD_POSTED_WINDOWS = ["today", "7d", "30d"] as const;
export type BoardPostedWindow = (typeof BOARD_POSTED_WINDOWS)[number] | "";

// The minimum salary slider range in each currency. Amounts are never compared across currencies.
export const BOARD_SALARY_RANGE: Record<
  SalaryCurrency,
  Readonly<{ min: number; max: number; step: number }>
> = {
  USD: { min: 0, max: 5_000, step: 500 },
  VND: { min: 0, max: 50_000_000, step: 5_000_000 },
};

export function isValidBoardSalary(
  currency: SalaryCurrency,
  raw: string,
): boolean {
  if (!/^\d+$/.test(raw)) return false;
  const amount = Number(raw);
  const { min, max, step } = BOARD_SALARY_RANGE[currency];
  return (
    Number.isSafeInteger(amount) &&
    amount > min &&
    amount <= max &&
    amount % step === 0
  );
}

export const BOARD_SORTS = ["newest", "salary_desc"] as const;
export type BoardSort = (typeof BOARD_SORTS)[number];

export type BoardFilters = Readonly<{
  search: string;
  location: string;
  type: string;
  level?: BoardLevel;
  // The minimum salary and the salary sort only mean something in one currency: without it both are off.
  salaryCurrency?: SalaryCurrency | "";
  minSalary?: string;
  posted?: BoardPostedWindow;
  sort?: BoardSort;
  page: number;
}>;
export type SearchParams = Record<string, string | string[] | undefined>;

export const defaultBoardFilters: BoardFilters = {
  search: "",
  location: "",
  type: "",
  level: "",
  salaryCurrency: "",
  minSalary: "",
  posted: "",
  sort: "newest",
  page: 1,
};

function single(value: string | string[] | undefined) {
  return typeof value === "string" ? value : null;
}

export function isFilterTooLong(value: string) {
  return Array.from(value.trim()).length > FILTER_MAX;
}

function text(value: string | string[] | undefined) {
  const trimmed = (single(value) ?? "").trim();
  return isFilterTooLong(trimmed) ? "" : trimmed;
}

// Unknown or malformed values fall back to the default instead of failing the page.
export function parseBoardFilters(params: SearchParams): BoardFilters {
  const page = Number(single(params.page));
  const rawLevel = text(params.level).toLowerCase();
  const level = (BOARD_LEVELS as readonly string[]).includes(rawLevel)
    ? (rawLevel as BoardLevel)
    : "";
  const rawPosted = text(params.posted).toLowerCase();
  const posted = (BOARD_POSTED_WINDOWS as readonly string[]).includes(rawPosted)
    ? (rawPosted as BoardPostedWindow)
    : "";
  const rawCurrency = text(params.salaryCurrency).toUpperCase();
  const salaryCurrency =
    salaryCurrencies.find((currency) => currency === rawCurrency) ?? "";
  // The API refuses a minimum salary or the salary sort without a currency, as in an older saved link.
  const rawSalary = text(params.minSalary);
  const minSalary =
    salaryCurrency && isValidBoardSalary(salaryCurrency, rawSalary)
      ? rawSalary
      : "";
  const sort: BoardSort =
    salaryCurrency && text(params.sort) === "salary_desc"
      ? "salary_desc"
      : "newest";
  return {
    search: text(params.q),
    // An older link can hold another spelling ("Hanoi") of a listed place; postings are stored under one name.
    location: findPlace(text(params.location)) ?? text(params.location),
    type: text(params.type),
    level,
    salaryCurrency,
    minSalary,
    posted,
    sort,
    page: Number.isInteger(page) && page > 0 && page <= PAGE_MAX ? page : 1,
  };
}

export function hasTextFilters(filters: BoardFilters) {
  return (
    filters.search !== "" ||
    filters.location !== "" ||
    filters.type !== "" ||
    Boolean(filters.level) ||
    Boolean(filters.salaryCurrency) ||
    Boolean(filters.minSalary) ||
    Boolean(filters.posted) ||
    (Boolean(filters.sort) && filters.sort !== "newest")
  );
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// The posting open beside the list on wide screens. It is not a filter: the API never sees it, and
// a new search or page drops it so the first result of the new list is shown.
export function parseSelectedJob(params: SearchParams) {
  const job = single(params.job);
  return job && UUID.test(job) ? job.toLowerCase() : null;
}

/** The jobs saved on this device, in place of the search. */
export const savedJobsHref = (job: string | null = null) =>
  `${routes.jobs}?${new URLSearchParams({ view: "saved", ...(job ? { job } : {}) })}`;

// URL query for the board; defaults are left out to keep links short.
export function boardSearch(filters: BoardFilters, job: string | null = null) {
  const params = new URLSearchParams();
  if (filters.search) params.set("q", filters.search);
  if (filters.location) params.set("location", filters.location);
  if (filters.type) params.set("type", filters.type);
  if (filters.level) params.set("level", filters.level);
  if (filters.salaryCurrency)
    params.set("salaryCurrency", filters.salaryCurrency);
  if (filters.minSalary) params.set("minSalary", filters.minSalary);
  if (filters.posted) params.set("posted", filters.posted);
  if (filters.sort && filters.sort !== "newest")
    params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  if (job) params.set("job", job);
  const query = params.toString();
  return query ? `?${query}` : "";
}

function publishedFromForWindow(window?: BoardPostedWindow): string | null {
  if (!window) return null;
  const now = new Date();
  if (window === "today") {
    now.setHours(0, 0, 0, 0);
    return now.toISOString();
  }
  const days = window === "7d" ? 7 : 30;
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

// Another currency starts its amounts again; without one the salary sort is off too.
export function withSalaryCurrency(
  filters: BoardFilters,
  salaryCurrency: SalaryCurrency | "",
): Pick<BoardFilters, "salaryCurrency" | "minSalary" | "sort"> {
  return {
    salaryCurrency,
    minSalary: "",
    sort: salaryCurrency ? filters.sort : "newest",
  };
}

export function boardApiParams(filters: BoardFilters) {
  const params: Record<string, string | number> = {
    limit: BOARD_PAGE_SIZE,
    offset: (filters.page - 1) * BOARD_PAGE_SIZE,
  };
  if (filters.search) params.search = filters.search;
  if (filters.location) params.location = filters.location;
  if (filters.type) params.employment_type = filters.type;
  if (filters.level) params.seniority_level = filters.level;
  if (filters.salaryCurrency) params.salary_currency = filters.salaryCurrency;
  if (filters.minSalary) params.min_salary = Number(filters.minSalary);
  if (filters.sort && filters.sort !== "newest") params.sort = filters.sort;
  const publishedFrom = publishedFromForWindow(filters.posted);
  if (publishedFrom) params.published_from = publishedFrom;
  return params;
}
