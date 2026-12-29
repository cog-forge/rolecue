import { describe, expect, it } from "vitest";
import {
  boardApiParams,
  boardSearch,
  defaultBoardFilters,
  hasTextFilters,
  parseBoardFilters,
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
        minSalary: "1000",
        posted: "7d",
        sort: "salary_desc",
      }),
    ).toMatchObject({
      level: "senior",
      minSalary: "1000",
      posted: "7d",
      sort: "salary_desc",
    });
    expect(
      parseBoardFilters({
        level: "boss",
        minSalary: "-5",
        posted: "1y",
        sort: "oldest",
      }),
    ).toEqual(defaultBoardFilters);
  });

  it("drops an out-of-range old VND minSalary while keeping valid sort", () => {
    const old = parseBoardFilters({
      q: "Go",
      minSalary: "10000000",
      sort: "salary_desc",
    });
    expect(old).toEqual({
      ...defaultBoardFilters,
      search: "Go",
      sort: "salary_desc",
    });
    expect(boardApiParams(old)).toEqual({
      limit: 20,
      offset: 0,
      search: "Go",
      sort: "salary_desc",
    });
    expect(boardSearch(old)).toBe("?q=Go&sort=salary_desc");
  });

  it("only takes an amount within the USD range and step", () => {
    const minSalary = (amount: string) =>
      parseBoardFilters({ minSalary: amount }).minSalary;
    expect(minSalary("500")).toBe("500");
    expect(minSalary("2000")).toBe("2000");
    expect(minSalary("2500")).toBe("2500");
    // Out-of-range, off-step, or zero.
    expect(minSalary("0")).toBe("");
    expect(minSalary("20000000")).toBe("");
    expect(minSalary("750")).toBe("");
  });

  it("counts minSalary as an active filter", () => {
    expect(hasTextFilters(defaultBoardFilters)).toBe(false);
    expect(
      hasTextFilters({ ...defaultBoardFilters, minSalary: "1500" }),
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
      minSalary: "2000",
      sort: "salary_desc" as const,
      page: 2,
    };
    const query = boardSearch(filters);
    expect(query).toBe(
      "?q=Go+dev&location=H%C3%A0+N%E1%BB%99i&type=Full-time&minSalary=2000&sort=salary_desc&page=2",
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
      min_salary: 3000,
      sort: "salary_desc",
    });
  });
});
