import { describe, expect, it } from "vitest";
import {
  applicationsHref,
  filtersFrom,
} from "@/features/candidate/applications/utils/list-filters";

describe("application list filters", () => {
  it("reads known statuses and the order from the URL and ignores the rest", () => {
    expect(
      filtersFrom(
        new URLSearchParams(
          "status=rejected&status=nonsense&status=pending&sort=updated_desc",
        ),
      ),
    ).toEqual({ statuses: ["pending", "rejected"], sort: "updated_desc" });
    expect(filtersFrom(new URLSearchParams("sort=title"))).toEqual({
      statuses: [],
      sort: "recent",
    });
  });

  it("writes only what differs from the default list", () => {
    expect(applicationsHref({ statuses: [], sort: "recent" })).toBe(
      "/applications",
    );
    expect(
      applicationsHref(
        { statuses: ["approved", "rejected"], sort: "oldest" },
        2,
      ),
    ).toBe("/applications?status=approved&status=rejected&sort=oldest&page=2");
  });
});
