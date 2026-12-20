import { rubrics, metricList } from "./_d1220.mjs";
export default {
  name: "rubric-library-recruiter",
  path: "/recruiter/rubrics",
  viewport: { width: 1280, height: 900 },
  api(u) {
    if (u.pathname === "/evaluation-metrics") return metricList;
    if (u.pathname.startsWith("/rubrics/")) return rubrics.find((r) => u.pathname.endsWith(r.id)) ?? rubrics[0];
    if (u.pathname === "/rubrics") {
      const scope = u.searchParams.get("scope");
      const rows = scope === "own" ? rubrics.filter((r) => r.is_own) : scope === "system" ? rubrics.filter((r) => !r.is_own) : rubrics;
      return { items: rows, pagination: { limit: 20, offset: 0, total: rows.length } };
    }
    return undefined;
  },
  selector: "main",
};
