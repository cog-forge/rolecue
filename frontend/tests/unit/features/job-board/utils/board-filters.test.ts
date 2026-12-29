import { describe, expect, it } from "vitest";
import {
  boardApiParams,
  boardSearch,
  defaultBoardFilters,
  hasTextFilters,
  parseBoardFilters,
  withSalaryCurrency,
} from "@/features/job-board/utils/board-filters";

describe("board filters", () => {
  it("defaults when the URL has nothing", () => {
    expect(parseBoardFilters({})).toEqual(defaultBoardFilters);
  });

  it("reads and trims search, location, type and page", () => {
    expect(
      parseBoardFilters({
        q: "  Go ",
        location: " Hanoi",
        type: "Full-time ",
        page: "3",
      }),
    ).toEqual({
      ...defaultBoardFilters,
      search: "Go",
      location: "Hà Nội",
      type: "Full-time",
      page: 3,
    });
  });

  it("reads the level, salary, date and sort filters and drops unknown ones", () => {
    expect(
      parseBoardFilters({
        level: "Senior",
        salaryCurrency: "usd",
        minSalary: "1000",
        posted: "7d",
        sort: "salary_desc",
      }),
    ).toMatchObject({
      level: "senior",
      salaryCurrency: "USD",
      minSalary: "1000",
      posted: "7d",
      sort: "salary_desc",
    });
    expect(
      parseBoardFilters({
        level: "boss",
        salaryCurrency: "EUR",
        minSalary: "-5",
        posted: "1y",
        sort: "oldest",
      }),
    ).toEqual(defaultBoardFilters);
  });

  it("drops the salary filter and sort of an old link that names no currency", () => {
    const old = parseBoardFilters({
      q: "Go",
      minSalary: "10000000",
      sort: "salary_desc",
    });
    expect(old).toEqual({ ...defaultBoardFilters, search: "Go" });
    expect(boardApiParams(old)).toEqual({ limit: 20, offset: 0, search: "Go" });
    expect(boardSearch(old)).toBe("?q=Go");
  });

  it("only takes an amount within the chosen currency range and step", () => {
    const minSalary = (salaryCurrency: string, amount: string) =>
      parseBoardFilters({ salaryCurrency, minSalary: amount }).minSalary;
    expect(minSalary("USD", "500")).toBe("500");
    expect(minSalary("USD", "2000")).toBe("2000");
    expect(minSalary("USD", "2500")).toBe("2500");
    expect(minSalary("VND", "5000000")).toBe("5000000");
    expect(minSalary("VND", "20000000")).toBe("20000000");
    // Out-of-range, off-step, zero, or another currency's amount.
    expect(minSalary("USD", "0")).toBe("");
    expect(minSalary("USD", "20000000")).toBe("");
    expect(minSalary("USD", "750")).toBe("");
    expect(minSalary("VND", "1")).toBe("");
  });

  it("starts the amount again in another currency and turns the salary sort off without one", () => {
    const filters = {
      ...defaultBoardFilters,
      salaryCurrency: "USD" as const,
      minSalary: "2000",
      sort: "salary_desc" as const,
    };
    expect(withSalaryCurrency(filters, "VND")).toEqual({
      salaryCurrency: "VND",
      minSalary: "",
      sort: "salary_desc",
    });
    expect(withSalaryCurrency(filters, "")).toEqual({
      salaryCurrency: "",
      minSalary: "",
      sort: "newest",
    });
  });

  it("counts a currency on its own as a filter", () => {
    expect(hasTextFilters(defaultBoardFilters)).toBe(false);
    expect(
      hasTextFilters({ ...defaultBoardFilters, salaryCurrency: "VND" }),
    ).toBe(true);
  });

  it.each([
    ["0"],
    ["-1"],
    ["1.5"],
    ["abc"],
    ["107374184"], // offset would pass int32
  ])("falls back to page 1 for %s", (page) => {
    expect(parseBoardFilters({ page }).page).toBe(1);
  });

  it("keeps the last allowed page", () => {
    expect(parseBoardFilters({ page: "107374183" }).page).toBe(107374183);
  });

  it("ignores repeated params and over-long text", () => {
    const filters = parseBoardFilters({
      q: ["a", "b"],
      location: "x".repeat(201),
      type: "é".repeat(200),
    });
    expect(filters.search).toBe("");
    expect(filters.location).toBe("");
    expect(filters.type).toBe("é".repeat(200));
  });

  it("builds a short URL query that round-trips", () => {
    const filters = {
      ...defaultBoardFilters,
      search: "Go dev",
      location: "Hà Nội",
      type: "Full-time",
      salaryCurrency: "VND" as const,
      minSalary: "20000000",
      sort: "salary_desc" as const,
      page: 2,
    };
    const query = boardSearch(filters);
    expect(query).toBe(
      "?q=Go+dev&location=H%C3%A0+N%E1%BB%99i&type=Full-time&salaryCurrency=VND&minSalary=20000000&sort=salary_desc&page=2",
    );
    expect(
      parseBoardFilters(Object.fromEntries(new URLSearchParams(query))),
    ).toEqual(filters);
    expect(boardSearch(defaultBoardFilters)).toBe("");
  });

  it("maps filters to the Go query names", () => {
    expect(boardApiParams(defaultBoardFilters)).toEqual({
      limit: 20,
      offset: 0,
    });
    expect(
      boardApiParams({
        search: "Go",
        location: "Hà Nội",
        type: "Full-time",
        salaryCurrency: "USD",
        minSalary: "3000",
        sort: "salary_desc",
        page: 3,
      }),
    ).toEqual({
      limit: 20,
      offset: 40,
      search: "Go",
      location: "Hà Nội",
      employment_type: "Full-time",
      salary_currency: "USD",
      min_salary: 3000,
      sort: "salary_desc",
    });
  });
});
