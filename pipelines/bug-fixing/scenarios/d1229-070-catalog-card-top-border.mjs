import { candidate, id } from "./_batch-1216.mjs";

const items = [
  {
    id: id(1, "c"),
    title: "Nam Studio · Direct senior reviewer",
    description:
      "RoleCue course demo listing. A formal reviewer who asks how you would verify your assumptions.",
    default_personality: "formal",
    price_coins: 16,
    preview_url: `/marketplace/listings/${id(1, "c")}/preview`,
    seller: { id: id(10, "a"), display_name: "Phạm Khánh Anh" },
    already_owned: false,
    is_own_listing: false,
    created_at: "2026-12-20T10:00:00Z",
  },
  {
    id: id(2, "c"),
    title: "Mia · Calm technical mentor",
    description:
      "RoleCue course demo listing. A patient mentor who asks one practical follow-up at a time.",
    default_personality: "calm",
    price_coins: 9,
    preview_url: `/marketplace/listings/${id(2, "c")}/preview`,
    seller: { id: candidate.id, display_name: candidate.full_name },
    already_owned: false,
    is_own_listing: true,
    created_at: "2026-12-19T10:00:00Z",
  },
  {
    id: id(3, "c"),
    title: "Nam Studio · Product engineering lead",
    description:
      "RoleCue course demo listing. A formal reviewer who asks how you would verify your assumptions.",
    default_personality: "formal",
    price_coins: 14,
    preview_url: `/marketplace/listings/${id(3, "c")}/preview`,
    seller: { id: id(10, "a"), display_name: "Phạm Khánh Anh" },
    already_owned: true,
    is_own_listing: false,
    created_at: "2026-12-18T10:00:00Z",
  },
];

// Like the seeded previews: a white rounded margin above the picture.
const preview = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="800"><rect width="640" height="800" fill="#fff"/><rect y="40" width="640" height="760" rx="48" fill="#5b7fa6"/><circle cx="320" cy="330" r="120" fill="#f2d3bd"/><rect x="150" y="480" width="340" height="320" rx="120" fill="#22344f"/></svg>`;

export default {
  name: "d1229-070-catalog-card-top-border",
  path: "/marketplace",
  viewport: { width: 1280, height: 820 },
  dark: true,
  user: candidate,
  api(u) {
    if (u.pathname.endsWith("/preview"))
      return { __file: preview, contentType: "image/svg+xml" };
    if (u.pathname === "/marketplace/listings")
      return {
        items,
        pagination: { limit: 12, offset: 0, total: items.length },
      };
  },
  selector: "main",
};
