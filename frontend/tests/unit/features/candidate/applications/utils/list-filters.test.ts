import { describe, expect, it } from "vitest";
import {
  applicationsHref,
  filtersFrom,
} from "@/features/candidate/applications/utils/list-filters";

describe("application list filters", () => {
  it("reads the status and the order from the URL, and ignores what it does not know", () => {
    expect(
      filtersFrom(
        new URLSearchParams(
          "status=rejected&status=nonsense&sort=updated_desc",
        ),
      ),
    ).toEqual({ statuses: ["rejected"], sort: "updated_desc" });
    // A link from when several could be chosen shows them all.
    expect(
      filtersFrom(new URLSearchParams("status=rejected&status=pending")),
    ).toEqual({ statuses: [], sort: "recent" });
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
