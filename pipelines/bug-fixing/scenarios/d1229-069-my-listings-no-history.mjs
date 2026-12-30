import { candidate, id } from "./_batch-1216.mjs";

const listing = {
  id: id(1, "a"),
  title: "Mia · Calm technical mentor",
  description:
    "RoleCue course demo listing. A patient mentor who asks one practical follow-up at a time.",
  default_personality: "calm",
  price_coins: 9,
  preview_url: null,
  created_at: "2026-12-05T11:39:00Z",
  asset_id: id(2, "a"),
  status: "active",
  rights_note: "mine",
  review_note: null,
  reviewed_at: "2026-12-05T11:39:00Z",
  updated_at: "2026-12-05T11:39:00Z",
  can_edit: false,
  can_submit: false,
  can_delist: true,
};

export default {
  name: "d1229-069-my-listings-no-history",
  path: "/marketplace/my-listings",
  viewport: { width: 1280, height: 700 },
  user: candidate,
  api(u) {
    if (u.pathname === "/marketplace/my-listings")
      return {
        items: [listing],
        pagination: { limit: 12, offset: 0, total: 1 },
      };
  },
  selector: "main",
};
