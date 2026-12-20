import { describe, expect, it } from "vitest";
import {
  defaultListFilters,
  listApiParams,
  listSearch,
  parseListFilters,
} from "@/features/recruiter/job-postings/utils/list-filters";

describe("list filters", () => {
  it("reads valid URL values and falls back on anything else", () => {
    expect(
      parseListFilters({ status: "rejected", q: " Go ", page: "3" }),
    ).toEqual({
      status: "rejected",
      search: "Go",
      sort: "updated_desc",
      page: 3,
    });
    expect(
      parseListFilters({ status: "archived", page: "-1", q: ["a", "b"] }),
    ).toEqual(defaultListFilters);
    expect(parseListFilters({ q: "x".repeat(201) }).search).toBe("");
    // The offset Go receives must fit in an int32.
    expect(parseListFilters({ page: "107374183" }).page).toBe(107374183);
    expect(parseListFilters({ page: "107374184" }).page).toBe(1);
  });

  it("keeps links short and round-trips", () => {
    expect(listSearch(defaultListFilters)).toBe("");
    const filters = {
      status: "open" as const,
      search: "C# dev",
      sort: "updated_desc" as const,
      page: 2,
    };
    const query = listSearch(filters);
    expect(query).toBe("?status=open&q=C%23+dev&page=2");
    expect(
      parseListFilters(Object.fromEntries(new URLSearchParams(query))),
    ).toEqual(filters);
  });

  it("keeps a chosen order in the link and the Go query, and ignores an unknown one", () => {
    const filters = { ...defaultListFilters, sort: "created_asc" as const };
    expect(listSearch(filters)).toBe("?sort=created_asc");
    expect(listApiParams(filters)).toMatchObject({ sort: "created_asc" });
    expect(parseListFilters({ sort: "created_asc" })).toEqual(filters);
    expect(parseListFilters({ sort: "nope" }).sort).toBe("updated_desc");
  });

  it("builds the Go query, leaving out the all status and an empty search", () => {
    expect(listApiParams(defaultListFilters)).toEqual({ limit: 20, offset: 0 });
    expect(
      listApiParams({
        status: "pending",
        search: "Go",
        sort: "updated_desc" as const,
        page: 3,
      }),
    ).toEqual({
      limit: 20,
      offset: 40,
      status: "pending",
      review_submitted: "true",
      search: "Go",
    });
  });

  it.each(["approved", "draft", "withdrawn"])(
    "preserves the %s stage in links and shared URLs",
    (status) => {
      const filters = parseListFilters({ status, q: " Go ", page: "2" });
      expect(filters).toEqual({
        status,
        search: "Go",
        sort: "updated_desc" as const,
        page: 2,
      });
      expect(
        parseListFilters(
          Object.fromEntries(new URLSearchParams(listSearch(filters))),
        ),
      ).toEqual(filters);
    },
  );

  it("normalizes legacy preparing URL status to draft", () => {
    expect(parseListFilters({ status: "preparing", page: "2" })).toEqual({
      status: "draft",
      search: "",
      sort: "updated_desc",
      page: 2,
    });
  });

  it.each([
    ["approved", { status: "open", funded: "false" }],
    ["open", { status: "open", funded: "true" }],
    [
      "draft",
      { status: "pending", review_submitted: "false", withdrawn: "false" },
    ],
    [
      "withdrawn",
      { status: "pending", review_submitted: "false", withdrawn: "true" },
    ],
    [
      "preparing",
      { status: "pending", review_submitted: "false", withdrawn: "false" },
    ],
    ["pending", { status: "pending", review_submitted: "true" }],
  ] as const)(
    "filters the whole dataset for the %s stage",
    (status, expected) => {
      expect(
        listApiParams(parseListFilters({ status: String(status), page: "3" })),
      ).toEqual({
        limit: 20,
        offset: 40,
        ...expected,
      });
    },
  );
});
