// Avatar Marketplace cards align seller, description, and price pill regardless of 1-line vs 2-line titles.
export default {
  name: "d1229-165-marketplace-top-postings-align",
  path: "/marketplace",
  viewport: { width: 1280, height: 900 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === "/marketplace/listings")
      return {
        items: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            title: "Nam Studio · Product engineering lead interviewer",
            description: "Structured systems and leadership interviewer.",
            default_personality: "Direct and structured.",
            price_coins: 120,
            preview_url: null,
            created_at: "2026-12-20T00:00:00Z",
            seller: { display_name: "RoleCue Studio" },
            already_owned: false,
            is_own_listing: false,
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            title: "Linh",
            description: "Friendly frontend hiring manager.",
            default_personality: "Warm and encouraging.",
            price_coins: 80,
            preview_url: null,
            created_at: "2026-12-20T00:00:00Z",
            seller: { display_name: "Minh Tran" },
            already_owned: false,
            is_own_listing: false,
          },
          {
            id: "33333333-3333-4333-8333-333333333333",
            title: "Senior Cloud Architect & Platform Reviewer",
            description: "Deep technical reviewer.",
            default_personality: "Thorough and probing.",
            price_coins: 150,
            preview_url: null,
            created_at: "2026-12-20T00:00:00Z",
            seller: { display_name: "Lotus Talent" },
            already_owned: false,
            is_own_listing: false,
          },
        ],
        pagination: { limit: 12, offset: 0, total: 3 },
      };
  },
  selector: "main",
};
