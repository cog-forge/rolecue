// Filter by one owner, reload: the filter has to survive.
const people = [
  ["22222222-0000-4000-8000-000000000001", "Alex Carter"],
  ["22222222-0000-4000-8000-000000000002", "Mia Nguyen"],
];
const rows = people.flatMap(([id, name], p) =>
  [1, 2].map((n) => ({
    id: `11111111-0000-4000-8000-0000000000${p}${n}`,
    type: "practice",
    owner: { id, name, email: `${name.split(" ")[0].toLowerCase()}@example.com` },
    job_posting: null,
    score: 70 + n,
    has_report: true,
    has_recording: false,
  })),
);
export default {
  name: "admin-interview-filter-reload",
  path: "/admin/interviews",
  viewport: { width: 1280, height: 700 },
  user: { role: "admin", full_name: "Ada Admin", email: "admin@example.com" },
  api(url) {
    if (url.pathname !== "/admin/interviews") return undefined;
    const owner = url.searchParams.get("candidate_id");
    const items = owner ? rows.filter((r) => r.owner.id === owner) : rows;
    return { items, total: items.length, page: 1, page_size: 20 };
  },
  prepare: async (page) => {
    await page.getByRole("button", { name: /Alex Carter/ }).first().click();
    await page.waitForTimeout(1500);
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(3000);
  },
};
